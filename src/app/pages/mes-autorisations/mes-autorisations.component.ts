import {Component, OnInit, inject, DestroyRef} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {forkJoin, Observable, timer, switchMap, catchError, EMPTY} from 'rxjs';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {AnnuaireService} from '../../services/annuaire.service';
import {UsersService} from '../../services/users.service';
import {RhDemandesService,RhCircuitDto} from '../../services/rh-demandes.service';
import {Category, Dossier, Family, Notice, Options, RhPresencesService, Verification, clock, duration, dayString, download, hours, label} from '../../services/rh-presences.service';
import {RhCircuitComponent} from '../../shared/rh-circuit/rh-circuit.component';
import {VisaValidationComponent,VisaConfirmation} from '../../shared/rh-circuit/visa-validation.component';
import {extractErrorMessage} from '../../shared/error.utils';
import {AgendaComponent} from './agenda.component';

type View='create'|'mine'|'pending'|'calendar'|'report'|'alerts'|'rules'|'verify';
@Component({
  standalone:true, selector:'app-mes-autorisations',
  imports:[CommonModule,FormsModule,RouterLink,RhCircuitComponent,VisaValidationComponent,AgendaComponent],
  templateUrl:'./mes-autorisations.component.html',styleUrl:'./mes-autorisations.component.scss'
})
export class MesAutorisationsComponent implements OnInit {
  private rh=inject(RhDemandesService);
  private api=inject(RhPresencesService);
  private directory=inject(AnnuaireService);
  private users=inject(UsersService);
  private route=inject(ActivatedRoute);
  private destroy=inject(DestroyRef);
  view:View='mine';
  family:Family='SORTIE';
  busy=false;loading=false;error='';success='';
  options?:Options;
  verification?:Verification;
  circuit?:RhCircuitDto;
  mine:Dossier[]=[];pending:Dossier[]=[];notices:Notice[]=[];
  focus?:Dossier;signing?:Dossier;latest?:Dossier;
  decision?:'reject'|'correction';comment='';
  query='';status='';kind='';
  readonly today=dayString(new Date());
  readonly label=label;readonly hours=hours;readonly clock=clock;
  private listRequest=0;private sequence=0;private calendarRequest=0;private fileRequest=0;
  structureNames:Record<string,string>={DIRECTION:'Direction',SERVICE:'Service',AGENCE:'Agence'};
  structures:Record<string,{id?:string;nom?:string}[]>={};
  defaults:Record<string,string>={};
  start='';end='';portion='JOURNEE';departure='';arrival='';reason='';category='';substitute='';
  structure='DIRECTION';structureId='';origin='';fileName='';file='';reading=false;dragging=false;
  working?:number;workingError=false;
  rule:Category=this.blankRule();
  editing=false;
  blankRule():Category{return {code:'',libelle:'',active:true,obligatoire:false,quota:null,delai:48,famille:'ABSENCE'};}
  get categories(){return this.options?.categories.filter(c=>c.famille===this.family&&c.active)||[];}
  get selected(){return this.categories.find(c=>c.code===this.category);}
  get minutes(){return duration(this.departure,this.arrival);}
  get days(){
    if(!this.start||!this.end||this.start>this.end)return 0;
    return this.portion==='JOURNEE'?(Date.parse(this.end)-Date.parse(this.start))/86400000+1:.5;
  }
  get unread(){return this.notices.filter(n=>!n.lue).length;}
  get annualDays(){
    const year=new Date().getUTCFullYear();
    return this.mine.filter(d=>d.famille==='ABSENCE'&&d.statutValidation==='VALIDEE').reduce((sum,d)=>{
      const from=Math.max(Date.parse(d.dateDebut!),Date.UTC(year,0,1));
      const until=Math.min(Date.parse(d.dateFin!),Date.UTC(year,11,31));
      return sum+(until<from?0:d.nombreJours===.5?.5:(until-from)/86400000+1);
    },0);
  }
  get filtered(){
    return (this.view==='pending'?this.pending:this.mine).filter(d=>
      (!this.kind||this.kind===d.famille)&&(!this.status||this.status===d.statutValidation)&&
      [d.nomCompletDemandeur,d.id,d.motif,d.presence?.libelle].join(' ').toLowerCase().includes(this.query.trim().toLowerCase()));
  }
  get valid(){
    return this.circuit&&!this.circuit.blocage&&this.start>=this.today&&this.reason.trim()&&this.selected&&!this.reading
      &&(!this.selected.obligatoire||this.file)&&(this.family==='SORTIE'?this.structureId&&this.minutes>0:this.days>0&&this.days<=366);
  }
  ngOnInit(){
    const route=this.route.snapshot;
    if(route.params['id']){
      this.view='verify';
      this.api.verify(route.params['famille'],route.params['id']).subscribe({next:r=>this.verification=r,error:e=>this.fail(e)});
      return;
    }
    this.family=route.data['family']||'SORTIE';
    this.view=route.data['family']?'create':'mine';
    this.loadOptions();this.reload();this.preview();
    this.users.getUserWithMoreInfo().subscribe({next:u=>{
      this.defaults={DIRECTION:u.idDepartement||'',SERVICE:u.idService||'',AGENCE:u.idAgence||''};
      if(!this.structureId)this.structureId=this.defaults[this.structure];
    },error:e=>this.fail(e)});
    forkJoin({DIRECTION:this.directory.getDepartements(),SERVICE:this.directory.getServices(),AGENCE:this.directory.getAgences()})
      .subscribe({next:s=>this.structures=s,error:e=>this.fail(e)});
    timer(0,60000).pipe(switchMap(()=>this.api.alerts().pipe(catchError(()=>EMPTY))),takeUntilDestroyed(this.destroy))
      .subscribe(list=>this.notices=list);
  }
  loadOptions(){
    this.api.options().subscribe({next:data=>{this.options=data;this.pickCategory();},error:e=>this.fail(e)});
  }
  pickCategory(){
    if(!this.selected)this.category=this.categories.find(c=>c.code===(this.family==='SORTIE'?'PERSONNELLE':'AUTRE'))?.code||this.categories[0]?.code||'';
  }
  reload(){
    const seq=++this.listRequest;this.loading=true;
    forkJoin({a:this.rh.getMesAbsences(),s:this.rh.getMesDemandesAutorisationSortie(),
      av:this.rh.getAbsencesAValider(),sv:this.rh.getDemandesAutorisationSortieAValider()})
      .subscribe({next:r=>{
        if(seq!==this.listRequest)return;
        const merge=(aa:Dossier[],ss:Dossier[])=>[...aa,...ss].sort((a,b)=>this.date(b).localeCompare(this.date(a)));
        this.mine=merge(r.a.map(d=>({...d,famille:'ABSENCE'})),r.s.map(d=>({...d,famille:'SORTIE'})));
        this.pending=merge(r.av.map(d=>({...d,famille:'ABSENCE'})),r.sv.map(d=>({...d,famille:'SORTIE'})));
        this.loading=false;
      },error:e=>{if(seq===this.listRequest){this.loading=false;this.fail(e);}}});
  }
  date(d:Dossier){return d.dateDebut||d.dateSortie||'';}
  tab(v:View){
    if(this.busy)return;
    this.view=v;this.error='';this.success='';this.focus=undefined;this.decision=undefined;this.query=this.status=this.kind='';
    if(v==='pending'||v==='mine')this.reload();
    if(v==='alerts')this.api.alerts().subscribe({next:list=>this.notices=list,error:e=>this.fail(e)});
  }
  preview(){
    const seq=++this.sequence;this.circuit=undefined;
    this.rh.getCircuitApplicable(this.family).subscribe({next:c=>{if(seq===this.sequence)this.circuit=c;},error:e=>{if(seq===this.sequence)this.fail(e);}});
  }
  dates(){
    if(this.portion!=='JOURNEE'||this.end<this.start)this.end=this.start;
    const seq=++this.calendarRequest;this.working=undefined;this.workingError=false;
    if(this.family==='ABSENCE'&&this.days>0&&this.days<=366)this.api.working(this.start,this.end,this.portion).subscribe({
      next:w=>{if(seq===this.calendarRequest)this.working=w;},error:()=>{if(seq===this.calendarRequest)this.workingError=true;}});
  }
  reset(family:Family){
    this.family=family;this.start=this.end=this.reason=this.origin=this.departure=this.arrival=this.substitute='';
    this.portion='JOURNEE';this.working=undefined;this.workingError=false;this.calendarRequest++;
    this.category='';this.pickCategory();this.choose();this.preview();
  }
  choose(file?:File){
    const seq=++this.fileRequest;this.file=this.fileName='';this.reading=this.dragging=false;this.error='';
    if(!file)return;
    if(!file.size||file.size>2097152||!/[.](pdf|jpe?g|png)$/i.test(file.name)){this.error='Choisissez un PDF, JPEG ou PNG de 2 Mo maximum.';return;}
    this.reading=true;
    const reader=new FileReader();
    reader.onload=()=>{if(seq===this.fileRequest){this.file=String(reader.result).split(',')[1];this.fileName=file.name;this.reading=false;}};
    reader.onerror=()=>{if(seq===this.fileRequest){this.reading=false;this.error='Lecture du fichier impossible.';}};
    reader.readAsDataURL(file);
  }
  create(){
    if(!this.valid||this.busy)return;
    const sortie=this.family==='SORTIE';
    const presence={categorie:this.category,origine:this.origin||undefined,justificatif:this.file||undefined,
      ...(sortie?{depart:this.departure,retourPrevu:this.arrival}:{portion:this.portion,interimaireId:this.substitute||undefined})};
    const data=sortie?{dateSortie:this.start,typeStructure:this.structure,
      [this.structure==='SERVICE'?'idService':this.structure==='AGENCE'?'idAgence':'idDirection']:this.structureId}
      :{dateDebut:this.start,dateFin:this.end};
    this.send(this.api.create(this.family,{...data,presence,motif:this.reason.trim()}),'Demande transmise.',()=>{
      this.reset(this.family);this.view='mine';this.query=this.status=this.kind='';
    });
  }
  corrected(d:Dossier){return this.mine.some(r=>r.presence?.origine===d.id);}
  amend(d:Dossier){
    this.tab('create');this.reset(d.famille);
    this.origin=d.id!;this.start=this.date(d);this.end=d.dateFin||this.start;this.reason=d.motif||'';
    const p=d.presence;
    this.portion=p?.portion||'JOURNEE';this.category=p?.categorie||'';this.substitute=p?.interimaireId||'';
    this.departure=clock(p?.depart);this.arrival=clock(p?.retourPrevu);
    this.structure=d.typeStructure||'DIRECTION';
    this.structureId=(this.structure==='SERVICE'?d.idService:this.structure==='AGENCE'?d.idAgence:d.idDirection)||'';
    this.dates();
  }
  canReturn(d:Dossier){
    return d.statutValidation==='VALIDEE'&&d.dateSortie&&d.presence?.depart&&!d.presence.retourEffectif&&
      Date.parse(d.dateSortie+'T'+clock(d.presence.depart)+':00Z')<=Date.now();
  }
  late(d:Dossier){
    return d.statutValidation==='VALIDEE'&&d.dateSortie&&d.presence?.retourPrevu&&
      Date.parse(d.dateSortie+'T'+clock(d.presence.retourPrevu)+':00Z')<(d.presence.retourEffectif?Date.parse(d.presence.retourEffectif):Date.now());
  }
  returned(d:Dossier){if(confirm('Enregistrer votre retour à l’heure actuelle ?'))this.send(this.api.returned(d),'Retour enregistré.');}
  cancel(d:Dossier){if(confirm('Annuler cette demande ?'))this.send(this.api.cancel(d),'Demande annulée.');}
  open(d:Dossier){this.focus=this.focus===d?undefined:d;this.decision=undefined;this.comment='';}
  approve(d:Dossier,v:VisaConfirmation){
    if(this.signing!==d||!d.circuit?.peutDecider)return;
    const args=[d.id!,d.circuit.etapeCourante,v.commentaire,v.empreinte] as const;
    this.send(d.famille==='ABSENCE'?this.rh.validerAbsence(...args):this.rh.validerAutorisationSortie(...args),
      'Signature ajoutée à la fiche.',r=>this.latest={...r as Dossier,famille:d.famille});
  }
  decide(d:Dossier){
    if(!this.comment.trim()||!d.circuit?.peutDecider)return;
    const args=[d.id!,d.circuit.etapeCourante,this.comment.trim()] as const;
    if(this.decision==='correction')this.send(this.api.correct(d,this.comment.trim()),'Demande renvoyée pour correction.');
    else if(this.decision==='reject')this.send(d.famille==='ABSENCE'?this.rh.rejeterAbsence(...args):this.rh.rejeterAutorisationSortie(...args),'Refus enregistré.');
  }
  send(call:Observable<unknown>,text:string,done?:(r:unknown)=>void){
    if(this.busy)return;
    this.busy=true;this.error=this.success='';this.latest=undefined;
    call.subscribe({next:r=>{this.busy=false;this.signing=this.focus=undefined;this.success=text;done?.(r);this.reload();},
      error:e=>{this.busy=false;this.signing=undefined;this.fail(e);}});
  }
  fail(e:unknown){this.error=extractErrorMessage(e,'Opération impossible. Veuillez réessayer.');}
  pdf(d:Dossier){
    const id=d.id!;
    (d.famille==='SORTIE'?this.rh.downloadAutorisationSortiePdf(id):d.statutValidation==='VALIDEE'?this.rh.documentAbsence(id):this.rh.ficheAbsence(id))
      .subscribe({next:b=>download(b,d.famille+'-'+id+'.pdf'),error:e=>this.fail(e)});
  }
  piece(d:Dossier){this.api.piece(d).subscribe({next:b=>download(b,d.presence!.piece!),error:e=>this.fail(e)});}
  mark(){this.api.read().subscribe({next:()=>this.notices.forEach(n=>n.lue=true),error:e=>this.fail(e)});}
  follow(n:Notice){
    const d=[...this.pending,...this.mine].find(v=>v.id===n.dossier);
    if(!d){this.error='Cette demande a quitté votre liste. Actualisez vos demandes.';return;}
    this.view=this.pending.includes(d)?'pending':'mine';this.query=d.id!;this.status=this.kind='';this.open(d);
  }
  saveRule(){
    this.send(this.api.categories(this.rule),'Catégorie enregistrée.',()=>{this.rule=this.blankRule();this.editing=false;this.loadOptions();});
  }
  editRule(c:Category){this.editing=true;this.rule={...c};}
}
