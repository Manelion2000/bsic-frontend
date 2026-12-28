import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { HabilitationsService, CircuitResponseDto } from '../../services/habilitations.service';
import { NotificationService } from '../../services/notification.service';
import { extractErrorMessage } from '../../shared/error.utils';

interface Parcours extends CircuitResponseDto {
  plateformes: string[];
  progression: number;
}

@Component({
  selector: 'app-bacircuit-workflow',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './bacircuit-workflow.component.html',
  styleUrl: './bacircuit-workflow.component.scss'
})
export class BacircuitWorkflowComponent implements OnInit {
  parcours: Parcours[] = [];
  loading = false;
  error = '';

  constructor(private router: Router, private api: HabilitationsService, private notifications: NotificationService) {}

  ngOnInit() { this.loadWorkflows(); }

  loadWorkflows() {
    this.loading = true;
    this.error = '';
    forkJoin({plateformes: this.api.getPlateformes(), circuits: this.api.getCircuitsV2()}).subscribe({
      next: ({plateformes, circuits}) => {
        this.parcours = circuits.map(c => {
          const noms = plateformes.filter(p => p.idCircuit === c.id).map(p => p.nom || p.code || '');
          const progression = !c.etapes?.length ? 0 : !c.actif ? 1 : noms.length ? 3 : 2;
          return {...c, plateformes: noms, progression};
        });
        this.loading = false;
      },
      error: e => {
        this.loading = false;
        this.error = extractErrorMessage(e, 'Impossible de charger les circuits.');
      }
    });
  }

  duplicateWorkflow(c: CircuitResponseDto) {
    if (!c.id || this.loading) return;
    const nom = prompt('Nom du nouveau circuit', (c.libelle || '').slice(0, 140) + ' (copie)')?.trim();
    if (!nom) return;
    this.loading = true;
    this.api.dupliquerCircuitV2(c.id, nom).subscribe({
      next: copie => {
        this.loading = false;
        this.notifications.showSuccess('Circuit dupliqué', 'Les étapes sont reprises. La copie reste à configurer.');
        this.router.navigate(['/bacircuit-config', copie.id]);
      },
      error: e => {
        this.loading = false;
        this.notifications.showError('Erreur', extractErrorMessage(e, 'Impossible de dupliquer le circuit.'));
      }
    });
  }

  deleteWorkflow(c: Parcours) {
    if (!c.id || c.plateformes.length || this.loading || !confirm('Supprimer le circuit « ' + c.libelle + ' » ?')) return;
    this.loading = true;
    this.api.deleteCircuitV2(c.id).subscribe({
      next: () => this.loadWorkflows(),
      error: e => {
        this.loading = false;
        this.notifications.showError('Erreur', extractErrorMessage(e, 'Impossible de supprimer le circuit.'));
      }
    });
  }
}
