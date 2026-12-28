import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { DragBoardDirective, BoardDrop } from '../../shared/drag-board.directive';
import { forkJoin } from 'rxjs';
import { extractErrorMessage } from '../../shared/error.utils';

import {
  HabilitationsService,
  BaPlateformeDto,
  BaPlateformeRoleDto,
  CircuitEtapeRequestDto,
  CircuitRequestDto,
  CircuitResponseDto
} from '../../services/habilitations.service';
import { AnnuaireService, BaDepartementDto, BaServiceDto } from '../../services/annuaire.service';
import { NotificationService } from '../../services/notification.service';

interface Resource {
  kind: 'DEPARTEMENT' | 'SERVICE' | 'role' | 'fonction';
  id: string;
  label: string;
  detail: string;
}

export interface CircuitConfigDto {
  id?: string;
  nomCircuit: string;
  description?: string;
  etapesConfig: EtapeConfigDto[];
  statut: 'ACTIF' | 'INACTIF' | 'EN_CONFIGURATION';
}

export interface EtapeConfigDto {
  id: string;
  idEtapeDefinition: string;
  ordre: number;
  libelle: string;
  type: 'DEPARTEMENT' | 'SERVICE';
  fonctionRequise?: string;
  roleId?: string;
  roleLibelle?: string;
  nomDepartement?: string;
  nomService?: string;
  delaiValidation?: number;
  obligatoire: boolean;
  actif?: boolean;
  conditions?: string;
}

export interface CircuitTemplateDto {
  id: string;
  nom: string;
  description: string;
  etapes: EtapeConfigDto[];
  estParDefaut: boolean;
}

@Component({
  selector: 'app-bacircuit-config',
  standalone: true,
  imports: [CommonModule, FormsModule, DragBoardDirective],
  templateUrl: './bacircuit-config.component.html',
  styleUrl: './bacircuit-config.component.scss'
})
export class BacircuitConfigComponent implements OnInit {
  circuitId: string | null = null;
  circuit: CircuitConfigDto | null = null;
  plateformes: BaPlateformeDto[] = [];
  departements: BaDepartementDto[] = [];
  services: BaServiceDto[] = [];
  roles: BaPlateformeRoleDto[] = [];
  readonly fonctions = ['CHEF_SERVICE', 'DIRECTEUR', 'DIRECTEUR_GENERAL_ADJOINT', 'DIRECTEUR_GENERAL'];
  templates: CircuitTemplateDto[] = [];

  loading = false;
  saving = false;

  circuitForm: CircuitConfigDto = {
    nomCircuit: '',
    description: '',
    etapesConfig: [],
    statut: 'EN_CONFIGURATION'
  };

  selected?: EtapeConfigDto;
  search = '';
  group: 'structures' | 'validateurs' = 'structures';
  status = '';
  warning = false;
  readonly labels: Record<string, string> = {
    CHEF_SERVICE: 'Chef de service', DIRECTEUR: 'Directeur',
    DIRECTEUR_GENERAL_ADJOINT: 'Directeur général adjoint', DIRECTEUR_GENERAL: 'Directeur général'
  };
  private history: {steps: EtapeConfigDto[]; selected?: string}[] = [];
  private nextId = 0;

  get steps() { return this.circuitForm.etapesConfig; }
  get canUndo() { return this.history.length > 0 && !this.saving; }
  get resources(): Resource[] {
    const items: Resource[] = [];
    if (this.group === 'structures') {
      for (const d of this.departements) if (d.id) items.push({kind:'DEPARTEMENT', id:d.id, label:this.getDepartementLabel(d), detail:d.code || 'Département'});
      for (const s of this.services) if (s.id) items.push({kind:'SERVICE', id:s.id, label:this.getServiceLabel(s), detail:s.nomDepartement || s.code || 'Service'});
    } else {
      for (const id of this.fonctions) items.push({kind:'fonction', id, label:this.labels[id], detail:'Fonction'});
      for (const r of this.roles) if (r.id) items.push({kind:'role', id:r.id, label:r.nom || r.id, detail:'Rôle'});
    }
    const norm = (str: string) => (str || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const term = norm(this.search.trim());
    return items.filter(r => !term || norm(r.label + ' ' + r.detail).includes(term));
  }

  resourceKey(_i: number, r: Resource) { return r.kind + ':' + r.id; }
  used(r: Resource) { return this.steps.some(s => s.type === r.kind && s.idEtapeDefinition === r.id); }
  get incomplete() { return this.steps.filter(s => this.missing(s)).length; }
  missing(s: EtapeConfigDto) {
    return !s.idEtapeDefinition || (!s.roleId && !s.fonctionRequise?.trim()) ||
      (this.circuitForm.statut === 'ACTIF' && s.actif === false) ||
      (s.delaiValidation != null && (!Number.isInteger(s.delaiValidation) || s.delaiValidation < 1 || s.delaiValidation > 30));
  }

  private announce(message: string, warning = false) {
    this.status = message;
    this.warning = warning;
  }

  remember() {
    if (this.history.length >= 25) this.history.shift();
    this.history.push({steps: structuredClone(this.steps), selected: this.selected?.id});
  }

  undo() {
    if (!this.canUndo) return;
    const action = this.history.pop()!;
    this.circuitForm.etapesConfig = action.steps;
    this.selected = this.steps.find(s => s.id === action.selected) || this.steps[0];
    this.announce('Dernière modification des étapes annulée.');
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private habilitationsService: HabilitationsService,
    private annuaireService: AnnuaireService,
    private notificationService: NotificationService
  ) {}

  ngOnInit(): void {
    this.loadReferences();
    this.route.paramMap.subscribe(params => {
      this.circuitId = params.get('id');
      this.circuit = null;
      this.plateformes = [];
      this.initNewCircuit();
      if (this.circuitId) {
        this.loadCircuit();
      } else {
        const template = this.route.snapshot.queryParamMap.get('modele');
        if (template === 'standard') this.applyTemplate(this.templates[0]);
        if (template === 'simple') this.addEtape();
      }
    });
  }

  loadCircuit(): void {
    if (!this.circuitId) return;
    this.loading = true;
    forkJoin({
      circuit: this.habilitationsService.getCircuitByIdV2(this.circuitId),
      plateformes: this.habilitationsService.getPlateformes()
    }).subscribe({
      next: ({ circuit, plateformes }) => {
        if (circuit.id !== this.circuitId) return;
        this.plateformes = plateformes.filter(p => p.idCircuit === circuit.id);
        const mapped = this.toCircuitConfig(circuit);
        this.circuit = mapped;
        this.circuitForm = structuredClone(mapped);
        this.selected = this.steps[0];
        this.loading = false;
      },
      error: () => {
        this.notificationService.showError('Erreur', 'Impossible de charger le circuit');
        this.loading = false;
      }
    });
  }

  initNewCircuit(): void {
    this.selected = undefined;
    this.history = [];
    this.announce('');
    this.circuitForm = {
      nomCircuit: '',
      description: '',
      etapesConfig: [],
      statut: 'EN_CONFIGURATION'
    };
  }

  loadReferences(): void {
    this.annuaireService.getDepartements().subscribe({
      next: (departements) => this.departements = departements || []
    });
    this.annuaireService.getServices().subscribe({
      next: (services) => this.services = services || []
    });
    this.habilitationsService.getPlateformeRoles('').subscribe({
      next: (roles) => this.roles = roles || []
    });
    this.loadTemplates();
  }

  loadTemplates(): void {
    this.templates = [
      {
        id: 'standard',
        nom: 'Circuit Standard',
        description: 'DIT -> DRH -> DGA -> DG',
        estParDefaut: true,
        etapes: [
          { id: '1', idEtapeDefinition: '', ordre: 1, libelle: 'Validation DIT', type: 'DEPARTEMENT', obligatoire: true },
          { id: '2', idEtapeDefinition: '', ordre: 2, libelle: 'Validation DRH', type: 'DEPARTEMENT', obligatoire: true },
          { id: '3', idEtapeDefinition: '', ordre: 3, libelle: 'Validation DGA', type: 'DEPARTEMENT', obligatoire: true },
          { id: '4', idEtapeDefinition: '', ordre: 4, libelle: 'Validation DG', type: 'DEPARTEMENT', obligatoire: true }
        ]
      }
    ];
  }

  private blank(): EtapeConfigDto {
    return {id:'new-' + ++this.nextId, idEtapeDefinition:'', ordre:0, libelle:'Étape à compléter',
      type:'DEPARTEMENT', delaiValidation:7, obligatoire:true, actif:true, conditions:''};
  }

  addEtape() {
    if (this.saving) return;
    this.remember();
    this.selected = this.blank();
    this.steps.push(this.selected);
    this.reorderEtapes();
    this.announce('Choisissez un département ou un service pour cette étape.');
    this.revealSelection();
  }

  private revealSelection() {
    const current = this.selected;
    setTimeout(() => {
      if (current && current === this.selected) document.getElementById('step-' + current.ordre)?.scrollIntoView({block:'nearest'});
    });
  }

  addResource(r: Resource) {
    const validator = r.kind === 'role' || r.kind === 'fonction';
    const index = validator ? this.steps.indexOf(this.selected!) :
      this.selected && !this.selected.idEtapeDefinition ? this.steps.indexOf(this.selected) :
      this.steps.findIndex(s => !s.idEtapeDefinition);
    this.onBoardDrop({kind:r.kind, item:r.id, target:index < 0 ? 'end' : String(index), after:false});
  }

  onBoardDrop(action: BoardDrop) {
    if (this.saving || this.loading) return;
    const i = action.target === 'end' ? this.steps.length : Number(action.target);
    if (!Number.isInteger(i) || i < 0 || i > this.steps.length) return;
    const at = this.steps[i];
    const slot = i + (at && action.after ? 1 : 0);
    if (action.kind === 'step') {
      const from = this.steps.findIndex(s => s.id === action.item);
      if (from >= 0) this.move(from, slot > from ? slot - 1 : slot);
      return;
    }
    const r = this.resources.find(res => res.kind === action.kind && res.id === action.item);
    if (!r) return;
    if (r.kind === 'fonction' || r.kind === 'role') {
      if (!at) return this.announce('Sélectionnez une étape pour lui attribuer un validateur.', true);
      this.remember();
      if (r.kind === 'fonction') at.fonctionRequise = r.id;
      else { at.roleId = r.id; at.roleLibelle = r.label; }
      this.selected = at;
      this.announce(r.label + ' ajouté à l’étape ' + at.ordre + '.');
      return;
    }
    if (this.used(r)) return this.announce('Cette structure figure déjà dans le circuit.', true);
    this.remember();
    const empty = at && !at.idEtapeDefinition;
    const s = empty ? at : this.blank();
    s.type = r.kind;
    s.idEtapeDefinition = r.id;
    this.onEtapeDefinitionChange(s);
    if (!empty) this.steps.splice(slot, 0, s);
    this.reorderEtapes();
    this.selected = s;
    this.announce(r.label + ' en position ' + s.ordre + '.');
    this.revealSelection();
  }

  changeStructure(s: EtapeConfigDto, id: string) {
    this.remember();
    s.idEtapeDefinition = id;
    this.onEtapeDefinitionChange(s);
  }
  changeType(s: EtapeConfigDto, type: EtapeConfigDto['type']) {
    this.remember();
    s.type = type;
    this.onEtapeTypeChange(s);
  }
  duplicate(s: EtapeConfigDto, id: string) {
    return this.steps.some(x => x !== s && x.type === s.type && x.idEtapeDefinition === id);
  }
  getDefinitionsForEtape(etape: EtapeConfigDto): { id: string; label: string }[] {
    if (etape.type === 'SERVICE') {
      return this.services
        .filter((s) => !!s.id)
        .map((s) => ({ id: s.id!, label: this.getServiceLabel(s) }));
    }
    return this.departements
      .filter((d) => !!d.id)
      .map((d) => ({ id: d.id!, label: this.getDepartementLabel(d) }));
  }

  onEtapeTypeChange(etape: EtapeConfigDto): void {
    etape.idEtapeDefinition = '';
    etape.nomDepartement = undefined;
    etape.nomService = undefined;
    etape.libelle = `Etape ${etape.ordre}`;
  }

  removeEtape(index: number) {
    if (this.saving || !this.steps[index]) return;
    this.remember();
    const [removed] = this.steps.splice(index, 1);
    this.reorderEtapes();
    if (this.selected === removed) this.selected = this.steps[index] || this.steps[index - 1];
    this.announce('Étape retirée. Vous pouvez annuler cette action.');
  }

  reorderEtapes() {
    this.steps.forEach((s,i) => s.ordre = i + 1);
  }

  move(from: number, to: number) {
    if (this.saving || !this.steps[from] || !this.steps[to] || from === to) return;
    this.remember();
    const [s] = this.steps.splice(from, 1);
    this.steps.splice(to, 0, s);
    this.reorderEtapes();
    this.selected = s;
    this.announce(s.libelle + ' déplacé en position ' + s.ordre + '.');
    this.revealSelection();
  }

  applyTemplate(template: CircuitTemplateDto): void {
    if (this.steps.length && !confirm('Remplacer les étapes actuelles par ce modèle ?')) return;
    this.remember();
    this.circuitForm.etapesConfig = template.etapes.map((etape, index) => ({
      ...etape,
      id: `${Date.now()}-${index}`,
      ordre: index + 1
    }));
    this.selected = this.steps[0];
    this.announce('Modèle appliqué. Déposez une structure sur chaque étape à compléter.');
  }

  saveCircuit(): void {
    if (this.loading || this.saving || (this.circuitId && !this.circuit)) return;
    if (!this.circuitForm.nomCircuit.trim()) {
      this.notificationService.showWarning('Formulaire incomplet', 'Veuillez remplir tous les champs obligatoires');
      return;
    }
    if (this.circuitForm.etapesConfig.length === 0) {
      this.notificationService.showWarning('Circuit vide', 'Un circuit doit contenir au moins une etape');
      return;
    }
    if (this.circuitForm.etapesConfig.some((e) => !e.idEtapeDefinition)) {
      this.selected = this.steps.find(e => !e.idEtapeDefinition);
      this.notificationService.showWarning('Etapes invalides', 'Chaque etape doit etre associee a un departement ou un service.');
      return;
    }

    const targets = new Set<string>();
    for (const [i, e] of this.circuitForm.etapesConfig.entries()) {
      const key = e.type + ':' + e.idEtapeDefinition;
      const warn = (message: string) => { this.selected = e; this.notificationService.showWarning('Étape ' + (i + 1), message); };
      if (targets.has(key)) return warn('Ce service ou département est déjà présent.');
      targets.add(key);
      if (!e.roleId && !e.fonctionRequise?.trim()) return warn('Choisissez un rôle ou précisez une fonction.');
      if (e.delaiValidation != null && (!Number.isInteger(e.delaiValidation) || e.delaiValidation < 1 || e.delaiValidation > 30)) {
        return warn('Saisissez un délai entier de 1 à 30 jours.');
      }
      if (e.actif === false && this.circuitForm.statut === 'ACTIF') return warn('Activez cette étape avant d’activer le circuit.');
    }
    if (this.plateformes.length && this.circuitForm.statut !== 'ACTIF') {
      this.notificationService.showWarning('Circuit affecté', 'Détachez les plateformes avant de désactiver le circuit.');
      return;
    }
    this.saving = true;
    const payload: CircuitRequestDto = {
      libelle: this.circuitForm.nomCircuit.trim(),
      description: this.circuitForm.description,
      statutCircuit: this.circuitForm.statut,
      actif: this.circuitForm.statut === 'ACTIF'
    };

    const etapesPayload: CircuitEtapeRequestDto[] = this.circuitForm.etapesConfig.map((etape, index) => ({
      type: etape.type,
      departementId: etape.type === 'DEPARTEMENT' ? etape.idEtapeDefinition : null,
      serviceId: etape.type === 'SERVICE' ? etape.idEtapeDefinition : null,
      roleId: etape.roleId || null,
      ordre: index + 1,
      obligatoire: etape.obligatoire,
      actif: etape.actif ?? true,
      fonctionRequise: etape.fonctionRequise || null,
      delaiValidationJours: etape.delaiValidation || null,
      conditions: etape.conditions || null
    }));
    payload.etapes = etapesPayload;

    const circuit$ = this.circuitId
      ? this.habilitationsService.updateCircuitV2(this.circuitId, payload)
      : this.habilitationsService.createCircuitV2(payload);

    circuit$.subscribe({
      next: saved => {
        this.notificationService.showSuccess('Circuit enregistré', 'La configuration a été sauvegardée.');
        this.saving = false;
        const queryParams = saved.actif && !this.plateformes.length ? {affecter: saved.id} : {};
        this.router.navigate(['/bacircuit'], {queryParams});
      },
      error: e => {
        this.notificationService.showError('Erreur', extractErrorMessage(e, 'Impossible de sauvegarder le circuit.'));
        this.saving = false;
      }
    });
  }

  testCircuit(): void {
    if (!this.circuitId) {
      this.notificationService.showWarning('Circuit non sauvegarde', 'Sauvegardez le circuit avant de le tester.');
      return;
    }
    this.notificationService.showInfo('Test en cours', 'Vérification des étapes enregistrées…');
    this.habilitationsService.testerCircuitV2(this.circuitId).subscribe({
      next: (valid) => {
        if (valid) {
          this.notificationService.showSuccess('Test reussi', 'Les étapes enregistrées sont cohérentes.');
          return;
        }
        this.notificationService.showWarning('Circuit invalide', 'Verifiez les etapes, leurs ordres et leurs structures.');
      },
      error: () => this.notificationService.showError('Erreur', 'Impossible de tester le circuit')
    });
  }

  duplicateCircuit(): void {
    if (!this.circuitId) {
      this.notificationService.showWarning('Circuit non sauvegarde', 'Sauvegardez le circuit avant de le dupliquer.');
      return;
    }
    const nouveauNom = prompt('Nom du nouveau circuit', `${this.circuitForm.nomCircuit} - copie`);
    if (!nouveauNom?.trim()) {
      return;
    }
    this.habilitationsService.dupliquerCircuitV2(this.circuitId, nouveauNom.trim()).subscribe({
      next: (circuit) => {
        this.notificationService.showSuccess('Circuit duplique', 'Le nouveau circuit a ete cree en configuration.');
        this.router.navigate(['/bacircuit-config', circuit.id]);
      },
      error: e => this.notificationService.showError('Erreur', extractErrorMessage(e, 'Impossible de dupliquer le circuit.'))
    });
  }

  exportCircuit(): void {
    const data = JSON.stringify(this.circuitForm, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.circuitForm.nomCircuit.replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.notificationService.showSuccess('Export reussi', 'Le circuit a ete exporte');
  }

  goBack(): void {
    this.router.navigate(['/bacircuit']);
  }

  onEtapeDefinitionChange(etape: EtapeConfigDto): void {
    const definitions = this.getDefinitionsForEtape(etape);
    if (!etape.idEtapeDefinition) etape.libelle = 'Étape à compléter';
    const def = definitions.find((e) => e.id === etape.idEtapeDefinition);
    if (etape.type === 'SERVICE') {
      etape.nomService = def?.label;
      etape.nomDepartement = undefined;
      etape.libelle = def?.label || etape.libelle;
      return;
    }
    etape.nomDepartement = def?.label;
    etape.nomService = undefined;
    etape.libelle = def?.label || etape.libelle;
  }

  getRoleLabel(etape: EtapeConfigDto): string {
    if (!etape.roleId) {
      return '-';
    }
    return this.roles.find((role) => role.id === etape.roleId)?.nom
      || etape.roleLibelle
      || etape.roleId;
  }

  private toCircuitConfig(circuit: CircuitResponseDto): CircuitConfigDto {
    return {
      id: circuit.id,
      nomCircuit: circuit.libelle || '',
      description: circuit.description,
      etapesConfig: (circuit.etapes || []).map((etape, index) => ({
        id: etape.id || `${index + 1}`,
        idEtapeDefinition: etape.departementId || etape.serviceId || '',
        ordre: etape.ordre || index + 1,
        libelle: etape.departementLibelle || etape.serviceLibelle || `Etape ${index + 1}`,
        type: etape.type || (etape.serviceId ? 'SERVICE' : 'DEPARTEMENT'),
        nomDepartement: etape.departementLibelle,
        nomService: etape.serviceLibelle,
        fonctionRequise: etape.fonctionRequise || undefined,
        roleId: etape.roleId || undefined,
        roleLibelle: etape.roleLibelle || undefined,
        actif: etape.actif ?? true,
        delaiValidation: etape.delaiValidationJours ?? undefined,
        obligatoire: etape.obligatoire ?? true,
        conditions: etape.conditions || ''
      })),
      statut: circuit.statutCircuit || (circuit.actif ? 'ACTIF' : 'INACTIF')
    };
  }

  private getDepartementLabel(dep: BaDepartementDto): string {
    return dep.nom || dep.code || dep.id || 'Departement';
  }

  private getServiceLabel(service: BaServiceDto): string {
    return service.nom || service.code || service.id || 'Service';
  }
}
