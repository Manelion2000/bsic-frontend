import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {of} from 'rxjs';
import {MesAutorisationsComponent} from './mes-autorisations.component';
import {AgendaComponent} from './agenda.component';
import {RhPresencesService,PresenceEvent,Agent,duration} from '../../services/rh-presences.service';
import {RhDemandesService} from '../../services/rh-demandes.service';
import {UsersService} from '../../services/users.service';
import {AnnuaireService} from '../../services/annuaire.service';

describe('Mes autorisations',()=>{
  const circuit={etapes:[{libelle:'Direction',statut:'EN_ATTENTE',validateurs:[]}],etapeCourante:0,statut:'EN_ATTENTE',historique:[],peutDecider:true};
  const agent:Agent={id:'a',nom:'Agent',direction:'Opérations',service:'S',agence:'A'};
  const event:PresenceEvent={id:'1',agent:'a',famille:'ABSENCE',statut:'VALIDEE',debut:'2026-12-11',fin:'2026-12-11',
    portion:'MATIN',jours:.5,minutes:0,enCours:false,retard:false,depasse:false,bloque:false,delaiMinutes:15};
  const events:PresenceEvent[]=[event,{...event,id:'2',famille:'SORTIE',jours:0,minutes:90,retard:true,delaiMinutes:35},
    {...event,id:'3',statut:'EN_ATTENTE',jours:1,delaiMinutes:null,depasse:true}];
  let api:any,rh:any;
  beforeEach(()=>{
    api=jasmine.createSpyObj('api',['options','create','working','alerts','agenda','export','correct']);
    api.options.and.returnValue(of({admin:true,reporting:true,collegues:[],categories:[
      {code:'PERSONNELLE',famille:'SORTIE',active:true,libelle:'Personnel'},
      {code:'SANTE',famille:'ABSENCE',active:true,libelle:'Santé',obligatoire:true}]}));
    api.working.and.returnValue(of(.5));api.create.and.returnValue(of({}));api.alerts.and.returnValue(of([]));
    api.agenda.and.returnValue(of({agents:[agent],demandes:events}));api.correct.and.returnValue(of(null));
    rh=jasmine.createSpyObj('rh',['getMesAbsences','getAbsencesAValider','getMesDemandesAutorisationSortie','getDemandesAutorisationSortieAValider','getCircuitApplicable','validerAbsence']);
    for(const name of ['getMesAbsences','getAbsencesAValider','getMesDemandesAutorisationSortie','getDemandesAutorisationSortieAValider'])rh[name].and.returnValue(of([]));
    rh.getCircuitApplicable.and.returnValue(of(circuit));
    TestBed.configureTestingModule({imports:[MesAutorisationsComponent,AgendaComponent],providers:[provideRouter([]),
      {provide:RhPresencesService,useValue:api},{provide:RhDemandesService,useValue:rh},
      {provide:UsersService,useValue:{getUserWithMoreInfo:()=>of({idDepartement:'D'})}},
      {provide:AnnuaireService,useValue:{getDepartements:()=>of([{id:'D',nom:'Direction'}]),getAgences:()=>of([]),getServices:()=>of([])}}]});
  });
  function mount(){
    const fixture=TestBed.createComponent(MesAutorisationsComponent);
    fixture.detectChanges();return fixture;
  }
  it('soumet les deux horaires et refuse une plage inversée',()=>{
    const f=mount(),c=f.componentInstance;c.tab('create');f.detectChanges();
    c.start=c.today;c.reason='Test';c.departure='10:00';c.arrival='09:00';c.create();
    expect(duration(c.departure,c.arrival)).toBe(0);expect(api.create).not.toHaveBeenCalled();
    c.arrival='11:30';expect(c.minutes).toBe(90);c.create();
    expect(api.create).toHaveBeenCalledWith('SORTIE',jasmine.objectContaining({idDirection:'D',presence:jasmine.objectContaining({depart:'10:00',retourPrevu:'11:30'})}));
  });
  it('contrôle les pièces et limite une demi-journée à une seule date',async()=>{
    const f=mount(),c=f.componentInstance;c.tab('create');c.reset('ABSENCE');
    c.start=c.today;c.end='2099-01-01';c.portion='MATIN';c.dates();c.reason='Correction';f.detectChanges();
    expect(c.days).toBe(.5);expect(c.end).toBe(c.today);c.create();expect(api.create).not.toHaveBeenCalled();
    c.choose(new File(['x'],'x.exe'));expect(c.error).toContain('PDF');
    const dataTransfer=new DataTransfer();dataTransfer.items.add(new File(['contenu'],'x.pdf'));
    const original=FileReader.prototype.readAsDataURL;
    const finished=new Promise<void>(resolve=>{
      spyOn(FileReader.prototype,'readAsDataURL').and.callFake(function(this:FileReader,blob:Blob){
        this.addEventListener('loadend',()=>resolve(),{once:true});
        original.call(this,blob);
      });
    });
    f.nativeElement.querySelector('.drop').dispatchEvent(new DragEvent('drop',{dataTransfer}));
    await finished;expect(c.fileName).toBe('x.pdf');
    c.create();expect(api.create).toHaveBeenCalledWith('ABSENCE',jasmine.objectContaining({presence:jasmine.objectContaining({portion:'MATIN',justificatif:btoa('contenu')})}));
  });
  it('renvoie sans signer et exige une nouvelle soumission liée au dossier',()=>{
    rh.getAbsencesAValider.and.returnValue(of([{id:'x',circuit}]));
    const f=mount(),c=f.componentInstance;c.tab('pending');c.open(c.pending[0]);f.detectChanges();
    c.decision='correction';c.comment='Préciser';c.decide(c.pending[0]);
    expect(api.correct).toHaveBeenCalled();expect(rh.validerAbsence).not.toHaveBeenCalled();
    c.amend({id:'x',famille:'ABSENCE',dateDebut:c.today,motif:'Détail'});
    expect(c.origin).toBe('x');expect(c.file).toBe('');
  });
  it('transmet uniquement la validation et la signature confirmées',()=>{
    rh.getAbsencesAValider.and.returnValue(of([{id:'x',circuit}]));rh.validerAbsence.and.returnValue(of({id:'x'}));
    const c=mount().componentInstance;const d=c.pending[0];const v={commentaire:'ok',empreinte:'empreinte'};
    c.approve(d,v);expect(rh.validerAbsence).not.toHaveBeenCalled();
    c.signing=d;c.approve(d,v);expect(rh.validerAbsence).toHaveBeenCalledOnceWith('x',0,'ok','empreinte');
    expect(c.latest?.famille).toBe('ABSENCE');
  });
  it('regroupe sans additionner les demandes en attente',()=>{
    const f=TestBed.createComponent(AgendaComponent);f.componentRef.setInput('report',true);f.detectChanges();
    const c=f.componentInstance;
    expect(c.totalDays).toBe(.5);expect(c.totalMinutes).toBe(90);expect(c.average).toBe(25);
    expect(c.late).toBe(1);expect(c.overdue).toBe(1);expect(c.groups[0].days).toBe(.5);
  });
  it('affiche plusieurs événements du même jour et change de mois',()=>{
    const f=TestBed.createComponent(AgendaComponent);f.componentRef.setInput('report',false);f.detectChanges();
    const c=f.componentInstance;c.month='2026-12';c.changeMonth();f.detectChanges();
    expect(c.lines[0].byDay[event.debut].map(e=>c.code(e))).toEqual(['M','S','?']);
    c.changeMonth(1);expect(c.start).toBe('2027-01-01');
  });
});
