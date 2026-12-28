import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FonctionMetier, FonctionsMetierService, TraceMetier } from '../../services/fonctions-metier.service';
import { directoryFunction, directoryMatches, MAIN_FUNCTIONS } from '../../shared/directory.utils';
import { extractErrorMessage } from '../../shared/error.utils';

@Component({
  standalone: true,
  selector: 'app-fonctions-metier',
  imports: [CommonModule, FormsModule],
  templateUrl: './fonctions-metier.component.html',
  styleUrl: './fonctions-metier.component.scss'
})
export class FonctionsMetierComponent implements OnInit {
  private readonly api = inject(FonctionsMetierService);
  @ViewChild('dialog') dialog!: ElementRef<HTMLDialogElement>;
  readonly levels = MAIN_FUNCTIONS;
  readonly label = directoryFunction;
  readonly actions: Record<string,string> = {
    INITIALISATION: 'Initialisation', REPRISE: 'Reprise', CREATION: 'Création', MODIFICATION: 'Modification',
    ACTIVATION: 'Réactivation', DESACTIVATION: 'Désactivation', AFFECTATION: 'Affectation', FIN_AFFECTATION: 'Fin d’affectation'
  };
  jobs: FonctionMetier[] = [];
  traces: TraceMetier[] = [];
  selected?: FonctionMetier;
  mode: 'edit'|'status'|'history' = 'edit';
  query = '';
  level = '';
  status = '';
  loading = false;
  busy = false;
  error = '';
  feedback = '';
  dialogError = '';
  name = '';
  principal = '';

  ngOnInit(): void { this.load(); }

  get filtered(): FonctionMetier[] {
    return this.jobs.filter(m => (!this.level || m.fonction === this.level) &&
      (!this.status || (m.actif ? 'active' : 'inactive') === this.status) &&
      directoryMatches([m.libelle,m.code,this.label(m.fonction)],this.query));
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api.liste(true).subscribe({
      next: jobs => { this.jobs = jobs; this.loading = false; },
      error: err => { this.error = extractErrorMessage(err,'Chargement impossible.'); this.loading = false; }
    });
  }

  reserved(job: FonctionMetier): boolean {
    return ['FCT-008','FCT-009'].includes(job.code);
  }

  open(mode: 'edit'|'status'|'history', job?: FonctionMetier): void {
    this.selected = job;
    this.mode = mode;
    this.principal = job?.fonction || this.level || 'AGENT';
    this.name = job?.libelle || '';
    this.feedback = this.dialogError = '';
    this.traces = [];
    this.dialog.nativeElement.showModal();
    if (mode === 'history' && job) {
      this.busy = true;
      this.api.historique(job.code).subscribe({
        next: traces => { this.traces = traces; this.busy = false; },
        error: err => { this.dialogError = extractErrorMessage(err,'Historique indisponible.'); this.busy = false; }
      });
    }
  }

  save(): void {
    if (this.busy || this.mode === 'history' || !this.name.trim()) return;
    this.busy = true;
    this.dialogError = '';
    const m = this.selected;
    const request = m ? this.api.modifier(m,this.name,this.mode === 'status' ? !m.actif : m.actif)
                      : this.api.creer(this.principal,this.name);
    request.subscribe({
      next: saved => {
        this.busy = false;
        this.dialog.nativeElement.close();
        this.jobs = [...this.jobs.filter(j => j.code !== saved.code), saved].sort((x,y) => x.libelle.localeCompare(y.libelle,'fr'));
        this.feedback = saved.code + ' · ' + saved.libelle + (saved.actif ? ' enregistrée.' : ' désactivée.');
        if (!m) this.status = this.query = this.level = '';
      },
      error: err => {
        this.busy = false;
        this.dialogError = extractErrorMessage(err,'Enregistrement impossible.');
        if (err.status === 409) this.load();
      }
    });
  }
}
