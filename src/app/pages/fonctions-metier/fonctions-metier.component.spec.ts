import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { FonctionsMetierService } from '../../services/fonctions-metier.service';
import { FonctionsMetierComponent } from './fonctions-metier.component';

describe('Paramétrage des métiers', () => {
  const job = {code:'FCT-001',fonction:'AGENT',libelle:'Chargé de clientèle',actif:true,version:3,affectations:4};
  const api = jasmine.createSpyObj<FonctionsMetierService>('FonctionsMetierService',['liste','modifier','creer','historique']);
  function setup() {
    api.liste.and.returnValue(of([job]));
    TestBed.configureTestingModule({imports:[FonctionsMetierComponent],providers:[{provide:FonctionsMetierService,useValue:api}]});
    const f = TestBed.createComponent(FonctionsMetierComponent);
    f.detectChanges();
    return f;
  }
  it('recherche et désactive après confirmation en conservant le nombre de comptes', () => {
    const f = setup(), c = f.componentInstance;
    c.query='charge';
    expect(c.filtered).toEqual([job]);
    api.modifier.and.returnValue(of({...job,actif:false,version:4}));
    c.open('status',job); f.detectChanges();
    expect(f.nativeElement.querySelector('dialog').textContent).toContain('4 compte');
    c.save();
    expect(api.modifier).toHaveBeenCalledWith(job,job.libelle,false);
    c.status='inactive';
    expect(c.filtered[0].affectations).toBe(4);
  });
  it('conserve la saisie si un doublon est refusé', () => {
    const c = setup().componentInstance;
    api.creer.and.returnValue(throwError(() => ({status:409,message:'Doublon'})));
    c.open('edit'); c.name='Charge de clientele'; c.save();
    expect(c.dialogError).toBeTruthy();
    expect(c.dialog.nativeElement.open).toBeTrue();
    expect(c.name).toBe('Charge de clientele');
  });
  it('consulte les changements par code stable', () => {
    const c = setup().componentInstance;
    api.historique.and.returnValue(of([{acteur:'admin',action:'CREATION',dateAction:'2026-12-24T10:00:00Z',libelle:job.libelle}]));
    c.open('history',job);
    expect(api.historique).toHaveBeenCalledWith(job.code);
    expect(c.traces[0].action).toBe('CREATION');
  });
});
