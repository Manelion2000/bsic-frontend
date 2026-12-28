import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, Input, Output, ViewChild, OnChanges, SimpleChanges, inject } from '@angular/core';
import { ControlContainer, FormsModule, NgForm } from '@angular/forms';
import { BaAgenceDto, BaDepartementDto, BaServiceDto } from '../services/annuaire.service';
import { BaUserDto } from '../services/users.service';
import { FonctionMetier, FonctionsMetierService } from '../services/fonctions-metier.service';
import { extractErrorMessage } from './error.utils';
import { directoryFunction, directoryMatches, MAIN_FUNCTIONS } from './directory.utils';

@Component({
  standalone: true,
  selector: 'app-user-fields',
  imports: [CommonModule, FormsModule],
  viewProviders: [{ provide: ControlContainer, useExisting: NgForm }],
  templateUrl: './user-fields.component.html',
  styleUrl: './user-fields.component.scss'
})
export class UserFieldsComponent implements OnChanges {
  @Input({required: true}) form!: BaUserDto;
  @Input() departments: BaDepartementDto[] = [];
  @Input() services: BaServiceDto[] = [];
  @Input() agencies: BaAgenceDto[] = [];
  @Input() superiors: BaUserDto[] = [];
  @Input() directors: BaUserDto[] = [];
  @Input() agentOnly = false;
  @Input() busy = false;
  @Output() functionChange = new EventEmitter<void>();
  @Output() departmentChange = new EventEmitter<void>();
  @Output() serviceChange = new EventEmitter<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly functions = MAIN_FUNCTIONS;
  private readonly catalogue = inject(FonctionsMetierService);
  @ViewChild('addJob') addJob!: ElementRef<HTMLDialogElement>;
  jobs: FonctionMetier[] = [];
  jobSearch = '';
  jobError = '';
  newJob = '';
  creationError = '';
  loading = false;
  creating = false;
  private originalCode?: string;
  private originalFunction?: string;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['form']) return;
    this.originalCode = this.form.id ? this.form.codeFonctionMetier : undefined;
    this.originalFunction = this.form.fonction;
    this.jobSearch = '';
    if (changes['form'].firstChange) this.loadJobs();
  }

  loadJobs(): void {
    this.loading = true;
    this.jobError = '';
    this.catalogue.liste().subscribe({
      next: jobs => { this.jobs = jobs; this.loading = false; },
      error: err => {
        this.loading = false;
        this.jobError = extractErrorMessage(err, 'Impossible de charger les fonctions métier.');
      }
    });
  }

  get eligibleJobs(): FonctionMetier[] {
    return this.jobs.filter(job => job.actif && job.fonction === this.form.fonction);
  }
  get visibleJobs(): FonctionMetier[] {
    return this.eligibleJobs.filter(job => job.code === this.form.codeFonctionMetier ||
      directoryMatches([job.libelle, job.code], this.jobSearch));
  }
  get retainedJob(): string | undefined {
    if (this.originalCode && this.originalFunction === this.form.fonction &&
        !this.jobs.some(job => job.code === this.originalCode)) return this.originalCode;
    return undefined;
  }
  changeFunction(): void {
    this.jobSearch = '';
    this.form.codeFonctionMetier = this.originalFunction === this.form.fonction ? this.originalCode : undefined;
    this.functionChange.emit();
  }
  startJob(): void {
    this.newJob = this.jobSearch.trim();
    this.creationError = '';
    this.addJob.nativeElement.showModal();
  }
  createJob(): void {
    if (this.agentOnly || this.creating || !this.newJob.trim() || !this.form.fonction) return;
    this.creating = true;
    this.creationError = '';
    this.catalogue.creer(this.form.fonction, this.newJob).subscribe({
      next: job => {
        this.jobs = [...this.jobs, job].sort((a,b) => a.libelle.localeCompare(b.libelle, 'fr'));
        this.form.codeFonctionMetier = job.code;
        this.jobSearch = '';
        this.creating = false;
        this.addJob.nativeElement.close();
      },
      error: err => {
        this.creating = false;
        this.creationError = extractErrorMessage(err, 'La création de cette fonction a échoué.');
        if (err.status === 409) this.loadJobs();
      }
    });
  }


  focusFirstInvalid(): void {
    this.host.nativeElement.querySelector<HTMLElement>('input.ng-invalid, select.ng-invalid')?.focus();
  }

  readonly functionLabel = directoryFunction;
  get agent() { return this.form.fonction === 'AGENT'; }
  get branchManager() { return this.form.fonction === 'CHEF_AGENCE'; }
  get departmentRequired() {
    return !!this.form.fonction && !['DIRECTEUR_GENERAL', 'DIRECTEUR_GENERAL_ADJOINT'].includes(this.form.fonction);
  }
  get superiorLabel() {
    if (this.agent) return 'Chef de service';
    if (this.branchManager || this.form.fonction === 'CHEF_SERVICE') return 'Directeur du département';
    return 'Directeur général';
  }
}
