import {TestBed} from '@angular/core/testing';
import {of} from 'rxjs';
import {SignatureService} from '../../services/signature.service';
import {VisaValidationComponent} from './visa-validation.component';

describe('Visa des autorisations RH', () => {
  const status = {presente: true, qualite: 'Chef de service', empreinte: 'abc', miseAJour: null};
  let api: jasmine.SpyObj<SignatureService>;
  let file: File;

  beforeEach(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 60;
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)));
    file = new File([blob], 'visa.png', {type: 'image/png'});
    api = jasmine.createSpyObj('SignatureService', ['status', 'image', 'preview', 'upload']);
    api.status.and.returnValue(of(status));
    api.image.and.returnValue(of(file));
    api.preview.and.returnValue(of(file));
    api.upload.and.returnValue(of(status));
    TestBed.configureTestingModule({imports:[VisaValidationComponent], providers:[{provide: SignatureService, useValue: api}]});
  });

  it('permet de déposer et vérifier une image sans approuver automatiquement', async () => {
    api.status.and.returnValue(of({...status, presente: false, empreinte: null}));
    const fixture = TestBed.createComponent(VisaValidationComponent);
    const dialog = fixture.componentInstance;
    const confirmed = spyOn(dialog.confirmVisa, 'emit');
    fixture.detectChanges();
    const el = fixture.nativeElement;
    const button = el.querySelector('footer .btn--primary') as HTMLButtonElement;
    expect(button.disabled).toBeTrue();
    expect(el.textContent).toContain('Chef de service');
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    el.querySelector('.upload-zone').dispatchEvent(new DragEvent('drop', {dataTransfer}));
    fixture.detectChanges();
    expect(api.preview).toHaveBeenCalledOnceWith(file);
    expect(api.upload).not.toHaveBeenCalled();
    expect(button.disabled).toBeTrue();
    el.querySelector('.actions .btn--primary').click();
    fixture.detectChanges();
    expect(api.upload).toHaveBeenCalledOnceWith(file);
    expect(confirmed).not.toHaveBeenCalled();
    const image = el.querySelector('img') as HTMLImageElement;
    await image.decode();
    image.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Résolution faible');
    expect(button.disabled).toBeFalse();
    dialog.comment = '  Accord  ';
    button.click();
    expect(confirmed).toHaveBeenCalledOnceWith({commentaire: 'Accord', empreinte: 'abc'});
  });

  it('bloque un nouvel envoi pendant une validation et en cas de remplacement non enregistré', async () => {
    const fixture = TestBed.createComponent(VisaValidationComponent);
    const dialog = fixture.componentInstance;
    const confirmed = spyOn(dialog.confirmVisa, 'emit');
    fixture.detectChanges();
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    await image.decode();
    image.dispatchEvent(new Event('load'));
    expect(dialog.signature.readyToSign).toBeTrue();
    dialog.busy = true;
    dialog.approve();
    dialog.busy = false;
    dialog.signature.choose({target:{files:[file],value:''}} as unknown as Event);
    dialog.approve();
    expect(confirmed).not.toHaveBeenCalled();
    expect(api.upload).not.toHaveBeenCalled();
  });
});
