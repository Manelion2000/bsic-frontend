import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { extractErrorMessage } from '../../shared/error.utils';

import { HabilitationsService, 
         BaFicheHabilitationDto,
         BaPlateformeDto,
         BaFicheHabilitationEtapeDto
       } from '../../services/habilitations.service';
import { BaUserDto } from '../../services/annuaire.service';
import { UsersService } from '../../services/users.service';
import { NotificationService } from '../../services/notification.service';

@Component({
  selector: 'app-habilitations-workflow-simple',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './habilitations-workflow-simple.component.html',
  styleUrl: './habilitations-workflow-simple.component.scss'
})
export class HabilitationsWorkflowSimpleComponent implements OnInit {
  ficheId: string | null = null;
  fiche: BaFicheHabilitationDto | null = null;
  etapes: BaFicheHabilitationEtapeDto[] = [];
  plateforme: BaPlateformeDto | null = null;
  
  // Données pour les formulaires
  plateformes: BaPlateformeDto[] = [];
  employes: BaUserDto[] = [];
  
  // Formulaire de création
  ficheForm: BaFicheHabilitationDto = {
    priorite: 'NORMALE',
    statutHabilitation: 'EN_COURS'
  };
  
  // Formulaire de validation
  validationForm: {
    etapeId: string;
    commentaire: string;
    action: 'VALIDER' | 'REJETER';
  } = {
    etapeId: '',
    commentaire: '',
    action: 'VALIDER'
  };
  
  // État
  loading = false;
  submitted = false;
  showCreateForm = false;
  showValidationModal = false;
  selectedEtape: BaFicheHabilitationEtapeDto | null = null;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private habilitationsService: HabilitationsService,
    private usersService: UsersService,
    private notificationService: NotificationService
  ) {}

  ngOnInit(): void {
    this.ficheId = this.route.snapshot.paramMap.get('id');
    
    if (this.ficheId) {
      this.loadFicheData();
    } else {
      this.showCreateForm = true;
      this.loadReferences();
    }
  }

  // === CHARGEMENT DES DONNÉES ===
  
  loadFicheData(): void {
    if (!this.ficheId) return;
    
    this.loading = true;
    this.habilitationsService.getFicheById(this.ficheId).subscribe({
      next: (fiche) => {
        this.fiche = fiche;
        this.loadEtapesForFiche();
        this.loading = false;
      },
      error: () => {
        this.notificationService.showError('Erreur', 'Impossible de charger la fiche d\'habilitation');
        this.loading = false;
      }
    });
  }

  loadEtapesForFiche(): void {
    if (!this.ficheId) return;
    
    this.habilitationsService.getFichesEtapes(this.ficheId).subscribe({
      next: (etapes) => {
        this.etapes = etapes.sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
      },
      error: () => {
        this.notificationService.showError('Erreur', 'Impossible de charger les étapes');
      }
    });
  }

  loadReferences(): void {
    this.habilitationsService.getPlateformes().subscribe({
      next: (plateformes) => {
        this.plateformes = plateformes || [];
      }
    });

    this.usersService.getUsers().subscribe({
      next: (employes) => {
        this.employes = employes || [];
      }
    });

  }

  createFiche(formRef: NgForm): void {
    if (this.loading) return;
    this.submitted = true;
    const p = this.plateforme;
    if (formRef.invalid || !p?.id || !p.idCircuit || p.circuitDisponible === false) {
      this.notificationService.showWarning('Formulaire invalide', 'Sélectionnez un employé et une plateforme avec un circuit actif.');
      return;
    }
    this.loading = true;
    this.habilitationsService.createFiche({...this.ficheForm, idsPlateformes: [p.id], idCircuit: p.idCircuit}).subscribe({
      next: fiche => {
        this.loading = false;
        this.notificationService.showSuccess('Fiche créée', 'Les étapes de validation ont été initialisées.');
        this.fiche = fiche;
        this.ficheId = fiche.id || null;
        this.etapes = fiche.etapes || [];
        this.showCreateForm = false;
      },
      error: e => {
        this.loading = false;
        this.notificationService.showError('Erreur', extractErrorMessage(e, 'Impossible de créer la fiche.'));
        if (e.status === 409) {
          this.plateforme = null;
          this.loadReferences();
        }
      }
    });
  }

  goToCircuits(): void {
    this.router.navigate(['/bacircuit']);
  }

  // === VALIDATION DES ÉTAPES ===
  
  openValidationModal(etape: BaFicheHabilitationEtapeDto, action: 'VALIDER' | 'REJETER'): void {
    this.selectedEtape = etape;
    this.validationForm = {
      etapeId: etape.id!,
      commentaire: '',
      action
    };
    this.showValidationModal = true;
  }

  closeValidationModal(): void {
    this.showValidationModal = false;
    this.selectedEtape = null;
    this.validationForm = { etapeId: '', commentaire: '', action: 'VALIDER' };
  }

  validerEtape(): void {
    if (!this.selectedEtape) return;

    this.loading = true;
    const action$ = this.validationForm.action === 'VALIDER'
      ? this.habilitationsService.updateEtapeStatus(this.validationForm.etapeId, 'VALIDE', this.validationForm.commentaire)
      : this.habilitationsService.updateEtapeStatus(this.validationForm.etapeId, 'REJETE', this.validationForm.commentaire);

    action$.subscribe({
      next: () => {
        const actionText = this.validationForm.action === 'VALIDER' ? 'validée' : 'rejetée';
        this.notificationService.showSuccess('Étape ' + actionText, `L'étape a été ${actionText} avec succès`);
        this.closeValidationModal();
        this.loadFicheData(); // Recharger les données
        this.loading = false;
      },
      error: () => {
        this.notificationService.showError('Erreur', 'Impossible de mettre à jour cette étape');
        this.loading = false;
      }
    });
  }

  // === UTILITAIRES ===
  
  getStatutClass(statut: string): string {
    switch (statut) {
      case 'EN_COURS': return 'status--pending';
      case 'VALIDEE': return 'status--success';
      case 'REJETEE': return 'status--error';
      case 'EN_ATTENTE': return 'status--pending';
      case 'VALIDE': return 'status--success';
      case 'REJETE': return 'status--error';
      default: return '';
    }
  }

  getEtapeClass(etape: BaFicheHabilitationEtapeDto): string {
    if (etape.statutValidation === 'VALIDE') return 'etape--completed';
    if (etape.statutValidation === 'REJETE') return 'etape--rejected';
    if (this.isCurrentEtape(etape)) return 'etape--current';
    return 'etape--pending';
  }

  isCurrentEtape(etape: BaFicheHabilitationEtapeDto): boolean {
    const index = this.etapes.indexOf(etape);
    if (index === 0) return etape.statutValidation === 'EN_ATTENTE';
    
    const previousEtape = this.etapes[index - 1];
    return etape.statutValidation === 'EN_ATTENTE' && previousEtape.statutValidation === 'VALIDE';
  }

  canValidateEtape(etape: BaFicheHabilitationEtapeDto): boolean {
    return this.isCurrentEtape(etape);
  }

  getProgress(): number {
    if (this.etapes.length === 0) return 0;
    const completed = this.etapes.filter(e => e.statutValidation === 'VALIDE').length;
    return (completed / this.etapes.length) * 100;
  }

  // === NAVIGATION ===
  
  goToPlateformes(): void {
    this.router.navigate(['/informatique/plateformes']);
  }

  goToFiches(): void {
    this.router.navigate(['/habilitations/fiches']);
  }

  createNewFiche(): void {
    this.showCreateForm = true;
    this.fiche = null;
    this.ficheId = null;
    this.etapes = [];
    this.plateforme = null;
    this.submitted = false;
    this.ficheForm = {priorite:'NORMALE', statutHabilitation:'EN_COURS'};
    this.loadReferences();
  }
}
