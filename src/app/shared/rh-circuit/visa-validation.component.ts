import {AfterViewInit, Component, ElementRef, EventEmitter, Input, Output, ViewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {MaSignatureComponent} from '../../pages/ma-signature/ma-signature.component';

export interface VisaConfirmation { commentaire: string; empreinte: string; }

@Component({
  selector: 'app-visa-validation',
  standalone: true,
  imports: [FormsModule, MaSignatureComponent],
  template: `
    <dialog #dialog aria-labelledby="visa-title" (cancel)="$event.preventDefault(); close()">
      <h2 id="visa-title">Signer et approuver l’étape</h2>
      <p class="summary">{{summary}}</p>
      <p>Cette signature sera ajoutée à la fiche avec votre nom, votre fonction et la date de validation.</p>
      <fieldset [disabled]="busy">
        <app-ma-signature #signature [compact]="true"></app-ma-signature>
        <label>Commentaire facultatif
          <textarea rows="2" maxlength="1000" [(ngModel)]="comment"></textarea>
        </label>
      </fieldset>
      <footer>
        <button type="button" class="btn btn--light" [disabled]="busy || signature.busy" (click)="close()">Annuler</button>
        <button type="button" class="btn btn--primary" [disabled]="busy || !signature.readyToSign"
          (click)="approve()">{{busy ? 'Validation…' : 'Signer et approuver'}}</button>
      </footer>
    </dialog>`,
  styles: [`
    dialog { width:min(94vw,560px); max-height:92dvh; padding:24px; border:0; border-radius:16px; color:#18324d; }
    dialog::backdrop { background:rgba(13,32,52,.54); }
    h2 { margin:0; font-size:1.28rem; }
    .summary { font-weight:600; border-left:3px solid #b18933; padding-left:10px; overflow-wrap:anywhere; }
    p,label { font-size:.92rem; line-height:1.45; }
    fieldset { min-width:0; padding:0; margin:0; border:0; }
    label { display:block; margin:14px 0; }
    textarea { display:block; width:100%; box-sizing:border-box; margin-top:5px; padding:9px; border:1px solid #c6d2df; border-radius:8px; font:inherit; }
    footer { display:flex; flex-wrap:wrap; gap:10px; justify-content:flex-end; }
  `]
})
export class VisaValidationComponent implements AfterViewInit {
  @Input() summary = '';
  @Input() busy = false;
  @Output() cancelVisa = new EventEmitter<void>();
  @Output() confirmVisa = new EventEmitter<VisaConfirmation>();
  @ViewChild('dialog') dialog!: ElementRef<HTMLDialogElement>;
  @ViewChild(MaSignatureComponent) signature!: MaSignatureComponent;
  comment = '';

  ngAfterViewInit() { this.dialog.nativeElement.showModal(); }
  close() { if (!this.busy && !this.signature.busy) this.cancelVisa.emit(); }
  approve() {
    const empreinte = this.signature.status?.empreinte;
    if (!this.busy && this.signature.readyToSign && empreinte) {
      this.confirmVisa.emit({commentaire: this.comment.trim(), empreinte});
    }
  }
}
