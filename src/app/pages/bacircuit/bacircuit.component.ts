import { Component, OnInit } from '@angular/core';
import { DragBoardDirective, BoardDrop } from '../../shared/drag-board.directive';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, forkJoin, Observable, of } from 'rxjs';
import { HabilitationsService, BaPlateformeDto, CircuitResponseDto } from '../../services/habilitations.service';
import { PlateformesService } from '../../services/plateformes.service';
import { UsersService } from '../../services/users.service';
import { isAdministrator } from '../../services/administrator.guard';
import { NotificationService } from '../../services/notification.service';
import { extractErrorMessage } from '../../shared/error.utils';

interface Circuit extends CircuitResponseDto {
  plateformes: BaPlateformeDto[];
}

function normaliser(value = ''): string {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

@Component({
  selector: 'app-bacircuit',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DragBoardDirective],
  templateUrl: './bacircuit.component.html',
  styleUrl: './bacircuit.component.scss'
})
export class BacircuitComponent implements OnInit {
  circuits: Circuit[] = [];
  plateformes: BaPlateformeDto[] = [];
  loading = false;
  error = '';
  admin = false;
  canLink = false;
  searchTerm = '';
  selectedPlateforme = '';
  statut = '';
  showLinkForm = false;
  plateformeId = '';
  circuitId = '';
  motif = '';
  platformSearch = '';
  circuitSearch = '';
  linkMessage = '';
  detachRequested = false;

  constructor(private api: HabilitationsService, private catalogue: PlateformesService,
              private users: UsersService, private route: ActivatedRoute, private notifications: NotificationService) {}

  ngOnInit(): void {
    this.loadCircuits(this.route.snapshot.queryParamMap.get('affecter') || '');
  }

  loadCircuits(affecter = ''): void {
    this.loading = true;
    this.error = '';
    forkJoin({
      plateformes: this.api.getPlateformes(),
      circuits: this.api.getCircuitsV2(),
      droits: this.catalogue.configuration().pipe(catchError(() => of(null))),
      user: this.users.getUserWithMoreInfo().pipe(catchError(() => of(undefined)))
    }).subscribe({
      next: ({plateformes, circuits, droits, user}) => {
        this.admin = isAdministrator(user);
        this.canLink = !!droits?.gerer && droits.habilitations;
        this.plateformes = [...plateformes].sort((a,b) => (a.nom || '').localeCompare(b.nom || '', 'fr'));
        const groups = new Map<string, BaPlateformeDto[]>();
        for (const p of this.plateformes) {
          if (!p.idCircuit) continue;
          const group = groups.get(p.idCircuit) || [];
          group.push(p);
          groups.set(p.idCircuit, group);
        }
        this.circuits = circuits.map(c => ({...c, plateformes: groups.get(c.id || '') || []}));
        this.loading = false;
        if (this.canLink && affecter && this.actifs.some(c => c.id === affecter)) this.openLink(affecter);
      },
      error: e => {
        this.loading = false;
        this.error = extractErrorMessage(e, 'Impossible de charger les circuits et leurs plateformes.');
      }
    });
  }

  get actifs() {
    return this.circuits.filter(c => c.statutCircuit === 'ACTIF' && c.actif === true);
  }

  get filteredCircuits() {
    const term = normaliser(this.searchTerm);
    return this.circuits.filter(c =>
      (!this.statut || c.statutCircuit === this.statut) &&
      (!this.selectedPlateforme || (this.selectedPlateforme === 'sans'
        ? !c.plateformes.length : c.plateformes.some(p => p.id === this.selectedPlateforme))) &&
      (!term || [c.libelle, c.code, ...c.plateformes.flatMap(p => [p.nom, p.code])]
        .some(value => normaliser(value).includes(term))));
  }

  clearFilters() {
    this.searchTerm = this.statut = this.selectedPlateforme = '';
  }

  get plateforme() { return this.plateformes.find(p => p.id === this.plateformeId); }

  get platformChoices() {
    const term = normaliser(this.platformSearch);
    return this.plateformes.filter(p => !term || [p.code,p.nom,p.libelleCircuit].some(v => normaliser(v).includes(term)));
  }

  get destinations() {
    const term = normaliser(this.circuitSearch);
    return this.actifs.filter(c => !term || [c.libelle,c.code].some(v => normaliser(v).includes(term)));
  }

  selectPlatform(p: BaPlateformeDto) {
    if (!this.canLink || this.loading || !p.id) return;
    this.plateformeId = p.id;
    this.detachRequested = false;
    this.motif = '';
    this.linkMessage = 'Choisissez le circuit de destination ou déposez la plateforme dessus.';
  }

  prepareLink(action: BoardDrop) {
    if (!this.canLink || this.loading || this.error || action.kind !== 'platform') return;
    const p = this.plateformes.find(item => item.id === action.item);
    const c = this.actifs.find(item => item.id === action.target);
    if (!p?.id || p.version == null || (action.target && !c)) return;
    if ((p.idCircuit || '') === action.target) {
      this.notifications.showWarning('Affectation inchangée', 'Cette plateforme est déjà dans cette destination.');
      return;
    }
    if (this.showLinkForm && this.motif.trim() && (this.plateformeId !== p.id || this.circuitId !== action.target)
        && !confirm('Abandonner le motif en cours pour préparer une autre affectation ?')) return;
    if (this.plateformeId !== p.id || this.circuitId !== action.target) this.motif = '';
    this.plateformeId = p.id;
    this.circuitId = action.target;
    this.detachRequested = action.target === '';
    this.showLinkForm = true;
    this.linkMessage = (p.nom || p.code) + ' · ' + (p.libelleCircuit || 'Sans circuit') + ' → ' + (c?.libelle || 'Retrait du circuit');
    setTimeout(() => document.getElementById('linkMotif')?.focus());
  }

  openLink(circuitId = '') {
    this.platformSearch = this.circuitSearch = this.linkMessage = '';
    this.detachRequested = false;
    this.circuitId = circuitId;
    this.plateformeId = this.motif = '';
    this.showLinkForm = true;
    setTimeout(() => document.getElementById('platformSearch')?.focus());
  }

  get canSave() {
    const p = this.plateforme;
    return this.canLink && !this.loading && !!p?.id && p.version != null && !!this.motif.trim()
      && (p.idCircuit || '') !== this.circuitId && (this.circuitId ? this.actifs.some(c => c.id === this.circuitId) : this.detachRequested);
  }

  assignCircuitToPlateforme() {
    const p = this.plateforme;
    if (!this.canSave || !p?.id || p.version == null) return;
    if (p.idCircuit && !confirm(this.circuitId
        ? 'Remplacer le circuit de ' + p.nom + ' pour les nouvelles demandes ?'
        : 'Détacher ' + p.nom + ' ? Les nouvelles demandes seront bloquées jusqu’à sa réaffectation.')) return;
    this.perform(this.catalogue.affecterCircuit(p.id, p.version, this.circuitId, this.motif.trim()),
      this.circuitId ? 'Affectation enregistrée.' : 'Plateforme détachée.');
  }

  deleteCircuit(c: Circuit) {
    if (!this.admin || !c.id || c.plateformes.length || this.loading) return;
    if (confirm('Supprimer le circuit « ' + c.libelle + ' » ?')) {
      this.perform(this.api.deleteCircuitV2(c.id), 'Circuit supprimé.');
    }
  }

  toggleCircuitStatus(c: Circuit) {
    if (!this.admin || !c.id || this.loading) return;
    if (c.actif && c.plateformes.length) return;
    this.perform(c.actif ? this.api.desactiverCircuitV2(c.id) : this.api.activerCircuitV2(c.id),
      c.actif ? 'Circuit désactivé.' : 'Circuit activé.');
  }

  private perform(action: Observable<unknown>, message: string) {
    this.loading = true;
    action.subscribe({
      next: () => {
        this.notifications.showSuccess('Circuits', message);
        this.showLinkForm = false;
        this.loadCircuits();
      },
      error: e => {
        this.loading = false;
        this.notifications.showError('Opération impossible', extractErrorMessage(e, 'Vérifiez la configuration du circuit.'));
        if (e.status === 409) {
          this.showLinkForm = false;
          this.loadCircuits();
        }
      }
    });
  }
}
