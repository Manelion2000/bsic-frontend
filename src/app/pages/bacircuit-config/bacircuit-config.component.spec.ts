import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { BacircuitConfigComponent } from './bacircuit-config.component';
import { HabilitationsService } from '../../services/habilitations.service';
import { AnnuaireService } from '../../services/annuaire.service';
import { NotificationService } from '../../services/notification.service';

describe('Configuration guidée du circuit', () => {
  it('prépare le modèle sans écriture et demande un validateur avant activation', async () => {
    const api = jasmine.createSpyObj<HabilitationsService>('HabilitationsService',['createCircuitV2','getPlateformeRoles']);
    api.getPlateformeRoles.and.returnValue(of([]));
    api.createCircuitV2.and.returnValue(of({id:'c', actif:true}));
    const messages = jasmine.createSpyObj('Notifications',['showWarning','showSuccess']);
    await TestBed.configureTestingModule({
      imports:[BacircuitConfigComponent],
      providers:[provideRouter([]), {provide:HabilitationsService,useValue:api},
        {provide:ActivatedRoute,useValue:{paramMap:of(convertToParamMap({})),snapshot:{queryParamMap:convertToParamMap({modele:'simple'})}}},
        {provide:AnnuaireService,useValue:{getDepartements:()=>of([{id:'d',nom:'Direction'}]),getServices:()=>of([])}},
        {provide:NotificationService,useValue:messages}]
    }).compileComponents();
    const navigation = spyOn(TestBed.inject(Router),'navigate');
    const fixture = TestBed.createComponent(BacircuitConfigComponent);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    expect(c.circuitForm.etapesConfig.length).toBe(1);
    c.circuitForm.nomCircuit = 'Direction';
    c.circuitForm.statut = 'ACTIF';
    c.circuitForm.etapesConfig[0].idEtapeDefinition = 'd';
    c.saveCircuit();
    expect(api.createCircuitV2).not.toHaveBeenCalled();
    expect(messages.showWarning).toHaveBeenCalled();
    c.circuitForm.etapesConfig[0].fonctionRequise = 'DIRECTEUR';
    c.saveCircuit();
    expect(api.createCircuitV2.calls.mostRecent().args[0].etapes?.[0].fonctionRequise).toBe('DIRECTEUR');
    expect(navigation).toHaveBeenCalledWith(['/bacircuit'],{queryParams:{affecter:'c'}});
  });

  it('insère, déplace et annule sans perdre les propriétés de validation', async () => {
    const api = jasmine.createSpyObj<HabilitationsService>('HabilitationsService',['createCircuitV2','getPlateformeRoles']);
    api.getPlateformeRoles.and.returnValue(of([{id:'r',nom:'Visa'}]));
    api.createCircuitV2.and.returnValue(of({id:'c',actif:false}));
    await TestBed.configureTestingModule({
      imports:[BacircuitConfigComponent],
      providers:[provideRouter([]), {provide:HabilitationsService,useValue:api},
        {provide:ActivatedRoute,useValue:{paramMap:of(convertToParamMap({})),snapshot:{queryParamMap:convertToParamMap({})}}},
        {provide:AnnuaireService,useValue:{getDepartements:()=>of([{id:'d',nom:'Direction'}]),getServices:()=>of([{id:'s',nom:'Support'}])}},
        {provide:NotificationService,useValue:jasmine.createSpyObj('Notif',['showSuccess','showWarning'])}]
    }).compileComponents();
    spyOn(TestBed.inject(Router),'navigate');
    const fixture = TestBed.createComponent(BacircuitConfigComponent);
    const c = fixture.componentInstance;
    fixture.detectChanges();
    const find = (selector:string) => fixture.nativeElement.querySelector(selector) as HTMLElement;
    function drag(source:string,dest:string,after=false) {
      const from=find(source), to=find(dest);
      const dataTransfer=new DataTransfer();
      const rect=to.getBoundingClientRect();
      const event=(type:string)=>new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer,clientY:after?rect.bottom-1:rect.top+1});
      from.dispatchEvent(event('dragstart'));
      to.dispatchEvent(event('dragover'));
      expect(to.dataset['over']).toBeTruthy();
      to.dispatchEvent(event('drop'));
      expect(to.dataset['over']).toBeUndefined();
      fixture.detectChanges();
    }
    drag('[data-item="d"]','.empty');
    expect(c.steps[0].idEtapeDefinition).toBe('d');
    expect(find('[data-item="d"]').matches(':disabled')).toBeTrue();
    c.group='validateurs'; fixture.detectChanges();
    drag('[data-item="r"]','.node');
    c.group='structures';fixture.detectChanges();
    drag('[data-item="s"]','.node');
    expect(c.steps.map(s=>s.idEtapeDefinition)).toEqual(['s','d']);
    c.group='validateurs';fixture.detectChanges();
    drag('[data-item="CHEF_SERVICE"]','.node');
    drag('.handle','.node[data-target="1"]',true);
    expect(c.steps.map(s=>s.idEtapeDefinition)).toEqual(['d','s']);
    expect(c.steps.map(s=>s.ordre)).toEqual([1,2]);
    expect(c.steps[0].roleId).toBe('r');
    expect(c.selected?.fonctionRequise).toBe('CHEF_SERVICE');
    c.undo();
    expect(c.steps.map(s=>s.idEtapeDefinition)).toEqual(['s','d']);
    expect(api.createCircuitV2).not.toHaveBeenCalled();
    c.circuitForm.nomCircuit='Accès';
    c.saveCircuit();
    const sent=api.createCircuitV2.calls.mostRecent().args[0].etapes!;
    expect(sent[0].serviceId).toBe('s');
    expect(sent[1].roleId).toBe('r');
    expect(sent.map(s=>s.ordre)).toEqual([1,2]);
  });
});
