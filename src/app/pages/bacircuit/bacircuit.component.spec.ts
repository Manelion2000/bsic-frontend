import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { BacircuitComponent } from './bacircuit.component';
import { HabilitationsService, CircuitResponseDto } from '../../services/habilitations.service';
import { NotificationService } from '../../services/notification.service';
import { PlateformesService } from '../../services/plateformes.service';
import { UsersService } from '../../services/users.service';

describe('Circuits de validation', () => {
  let fixture: ComponentFixture<BacircuitComponent>;
  let c: BacircuitComponent;
  const plateformes = [
    {id:'a', nom:'Réseau', code:'NET', idCircuit:'x', version:3},
    {id:'b', nom:'Comptes', code:'BNK', idCircuit:'x', version:5},
    {id:'c', nom:'Intranet', code:'WEB', version:1}
  ];
  const circuits: CircuitResponseDto[] = [
    {id:'x', code:'CIR1', libelle:'Validation', actif:true, statutCircuit:'ACTIF', etapes:[{ordre:1,serviceLibelle:'Support'}]},
    {id:'y', code:'CIR2', libelle:'Projet', actif:false, statutCircuit:'EN_CONFIGURATION', etapes:[]}
  ];
  let api: jasmine.SpyObj<HabilitationsService>;
  let catalogue: jasmine.SpyObj<PlateformesService>;
  let users: jasmine.SpyObj<UsersService>;

  beforeEach(async () => {
    api = jasmine.createSpyObj('HabilitationsService', ['getPlateformes','getCircuitsV2','deleteCircuitV2','desactiverCircuitV2']);
    api.getPlateformes.and.returnValue(of(plateformes));
    api.getCircuitsV2.and.returnValue(of(circuits));
    catalogue = jasmine.createSpyObj('PlateformesService', ['configuration','affecterCircuit']);
    catalogue.configuration.and.returnValue(of({gerer:true,consulter:true,habilitations:true,circuits:[],departements:[],responsables:[]}));
    users = jasmine.createSpyObj('UsersService', ['getUserWithMoreInfo']);
    users.getUserWithMoreInfo.and.returnValue(of({roles:[{code:'BA_ADMIN'}]}));
    await TestBed.configureTestingModule({imports:[BacircuitComponent], providers:[
      provideRouter([]), {provide:HabilitationsService,useValue:api}, {provide:PlateformesService,useValue:catalogue},
      {provide:UsersService,useValue:users}, {provide:NotificationService,useValue:jasmine.createSpyObj('Notifications',['showSuccess','showError'])}
    ]}).compileComponents();
    fixture = TestBed.createComponent(BacircuitComponent);
    c = fixture.componentInstance;
  });

  it('affiche toutes les plateformes et recherche aussi par code et sans accent', () => {
    fixture.detectChanges();
    expect(api.getPlateformes).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelectorAll('.platform-name').length).toBe(2);
    for (const terme of ['reseau', 'BNK', ' cir1 ']) {
      c.searchTerm = terme;
      expect(c.filteredCircuits.map(row => row.id)).toEqual(['x']);
    }
    c.clearFilters();
    c.selectedPlateforme = 'a';
    expect(c.filteredCircuits.length).toBe(1);
    c.statut = 'INACTIF';
    expect(c.filteredCircuits).toEqual([]);
    c.clearFilters();
    c.selectedPlateforme = 'sans';
    expect(c.filteredCircuits.map(row => row.id)).toEqual(['y']);
  });

  it('interdit les opérations qui casseraient une liaison', () => {
    fixture.detectChanges();
    c.toggleCircuitStatus(c.circuits[0]);
    c.deleteCircuit(c.circuits[0]);
    expect(api.desactiverCircuitV2).not.toHaveBeenCalled();
    expect(api.deleteCircuitV2).not.toHaveBeenCalled();
    c.plateformeId = 'a'; c.motif = 'Test'; c.circuitId = 'y';
    expect(c.canSave).toBeFalse();
    c.circuitId = 'x';
    expect(c.canSave).toBeFalse();
  });

  it('recharge après un conflit sans écraser la nouvelle version', () => {
    fixture.detectChanges();
    catalogue.affecterCircuit.and.returnValue(throwError(() => ({status:409})));
    c.plateformeId = 'c'; c.circuitId = 'x'; c.motif = ' Mise en service ';
    c.assignCircuitToPlateforme();
    expect(catalogue.affecterCircuit).toHaveBeenCalledOnceWith('c',1,'x','Mise en service');
    expect(api.getPlateformes).toHaveBeenCalledTimes(2);
    expect(c.showLinkForm).toBeFalse();
  });

  it('reste consultable sans permission de gestion', () => {
    users.getUserWithMoreInfo.and.returnValue(of({roles:[]}));
    catalogue.configuration.and.returnValue(throwError(() => ({status:403})));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('article').length).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.circuit-actions').length).toBe(0);
    expect(c.canLink).toBeFalse();
  });

  it('prépare la liaison par dépôt sans écrire avant validation du motif', () => {
    fixture.detectChanges();
    c.openLink();fixture.detectChanges();
    const from=fixture.nativeElement.querySelector('[data-item="c"]') as HTMLElement;
    const to=fixture.nativeElement.querySelector('.destination') as HTMLElement;
    const dataTransfer=new DataTransfer();
    const event=(type:string)=>new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer});
    to.dispatchEvent(event('drop'));
    expect(c.plateformeId).toBe('');
    from.dispatchEvent(event('dragstart'));
    to.dispatchEvent(event('dragover'));
    expect(to.dataset['over']).toBe('on');
    to.dispatchEvent(event('drop'));
    fixture.detectChanges();
    expect(c.plateformeId).toBe('c');
    expect(c.circuitId).toBe('x');
    expect(c.canSave).toBeFalse();
    expect(catalogue.affecterCircuit).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelectorAll('article[data-target]').length).toBe(1);
    c.motif='Nouveau lien';
    expect(c.canSave).toBeTrue();
    c.prepareLink({kind:'platform',item:'a',target:'y',after:false});
    expect(c.circuitId).toBe('x');
  });

  it('accepte le toucher, nettoie un geste annulé et permet un retrait explicite', () => {
    fixture.detectChanges();
    c.openLink();fixture.detectChanges();
    const from=fixture.nativeElement.querySelector('[data-item="a"]') as HTMLElement;
    const to=fixture.nativeElement.querySelector('.detach') as HTMLElement;
    spyOn(document,'elementFromPoint').and.returnValue(to);
    const touch=(type:string,y:number)=>from.dispatchEvent(new PointerEvent(type,{
      bubbles:true,cancelable:true,pointerId:3,pointerType:'touch',isPrimary:true,clientX:100,clientY:y
    }));
    touch('pointerdown',90);touch('pointermove',150);
    expect(to.dataset['over']).toBe('on');
    touch('pointercancel',150);
    expect(to.dataset['over']).toBeUndefined();
    expect(c.plateformeId).toBe('');
    touch('pointerdown',90);touch('pointermove',160);touch('pointerup',160);
    expect(c.plateformeId).toBe('a');
    expect(c.circuitId).toBe('');
    expect(catalogue.affecterCircuit).not.toHaveBeenCalled();
  });

  it('exige un retrait explicite et le motif même après sélection d’une plateforme liée', () => {
    fixture.detectChanges();
    c.openLink();
    c.selectPlatform(c.plateformes.find(p => p.id === 'a')!);
    c.motif = 'Retrait';
    expect(c.canSave).toBeFalse();
    c.prepareLink({kind:'platform', item:'a', target:'', after:false});
    expect(c.canSave).toBeTrue();
    spyOn(window,'confirm').and.returnValue(false);
    c.assignCircuitToPlateforme();
    expect(catalogue.affecterCircuit).not.toHaveBeenCalled();
  });
});
