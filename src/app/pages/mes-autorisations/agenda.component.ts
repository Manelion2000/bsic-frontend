import {Component,inject,Input,OnChanges} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {Agenda,Agent,PresenceEvent,RhPresencesService,dayString,hours,clock,label,download} from '../../services/rh-presences.service';
import {extractErrorMessage} from '../../shared/error.utils';

type Line={person:Agent;days:number;minutes:number;late:number;count:number;byDay:Record<string,PresenceEvent[]>};
@Component({standalone:true,selector:'app-rh-agenda',imports:[CommonModule,FormsModule,RouterLink],
  templateUrl:'./agenda.component.html',styleUrls:['./mes-autorisations.component.scss','./agenda.component.scss']})
export class AgendaComponent implements OnChanges {
  @Input() report=false;
  private api=inject(RhPresencesService);
  private request=0;
  readonly today=dayString(new Date());
  readonly hours=hours;readonly label=label;readonly clock=clock;
  month=this.today.slice(0,7);start='';end='';
  search='';direction='';service='';agence='';statut='';famille='';
  loading=false;error='';ready=false;
  dates:string[]=[];lines:Line[]=[];events:PresenceEvent[]=[];
  people=new Map<string,Agent>();
  params:Record<string,string>={};
  average=0;late=0;out=0;absent=0;blocked=0;overdue=0;totalDays=0;totalMinutes=0;
  groups:{name:string;days:number;minutes:number}[]=[];
  group:'direction'|'service'|'agence'='direction';
  selected?:{agent:Agent;date:string;events:PresenceEvent[]};
  ngOnChanges(){
    this.search=this.direction=this.service=this.agence=this.statut=this.famille='';
    this.changeMonth();
  }
  changeMonth(offset=0){
    if(!this.month)return;
    const date=new Date(this.month+'-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+offset);
    this.start=dayString(date);this.month=this.start.slice(0,7);
    date.setUTCMonth(date.getUTCMonth()+1,0);this.end=dayString(date);
    this.load();
  }
  load(){
    this.error='';this.ready=false;this.selected=undefined;
    const seq=++this.request;this.loading=false;
    if(!this.start||!this.end||this.end<this.start||Date.parse(this.end)-Date.parse(this.start)>365*86400000){
      this.error='Sélectionnez une période de 1 à 366 jours.';return;
    }
    this.params={debut:this.start,fin:this.end,pilotage:String(this.report),recherche:this.search,direction:this.direction,
      service:this.service,agence:this.agence,statut:this.statut,famille:this.famille};
    this.loading=true;
    this.api.agenda(this.params).subscribe({next:r=>{if(seq!==this.request)return;this.prepare(r);this.loading=false;this.ready=true;},
      error:e=>{if(seq===this.request){this.loading=false;this.error=extractErrorMessage(e,'Chargement impossible.');}}});
  }
  prepare(data:Agenda){
    const dates:string[]=[];
    if(!this.report)for(let i=Date.parse(this.start);i<=Date.parse(this.end);i+=86400000)dates.push(dayString(new Date(i)));
    this.dates=dates;this.events=data.demandes;
    this.people=new Map(data.agents.map(a=>[a.id,a]));
    const byAgent=new Map<string,PresenceEvent[]>();
    for(const e of this.events){
      const list=byAgent.get(e.agent)||[];list.push(e);byAgent.set(e.agent,list);
    }
    this.lines=data.agents.map(person=>{
      const list=byAgent.get(person.id)||[];
      const approved=list.filter(e=>e.statut==='VALIDEE');
      const byDay:Record<string,PresenceEvent[]>={};
      for(const day of dates)byDay[day]=list.filter(e=>day>=e.debut&&day<=e.fin);
      return {person,byDay,count:list.length,days:approved.reduce((a,e)=>a+e.jours,0),
        minutes:approved.reduce((a,e)=>a+e.minutes,0),late:list.filter(e=>e.retard).length};
    }).filter(l=>!this.report||l.count);
    const delays=this.events.flatMap(e=>e.delaiMinutes==null?[]:[e.delaiMinutes]);
    this.average=delays.length?Math.round(delays.reduce((a,b)=>a+b,0)/delays.length):-1;
    this.absent=new Set(this.events.filter(e=>e.enCours&&e.famille==='ABSENCE').map(e=>e.agent)).size;
    this.out=new Set(this.events.filter(e=>e.enCours&&e.famille==='SORTIE').map(e=>e.agent)).size;
    this.late=this.events.filter(e=>e.retard).length;
    this.overdue=this.events.filter(e=>e.depasse).length;
    this.blocked=this.events.filter(e=>e.bloque).length;
    this.totalDays=this.lines.reduce((v,l)=>v+l.days,0);
    this.totalMinutes=this.lines.reduce((v,l)=>v+l.minutes,0);
    this.regroup();
  }
  regroup(){
    const totals=new Map<string,{name:string;days:number;minutes:number}>();
    for(const l of this.lines){
      const name=l.person[this.group]||'Non renseigné';
      const total=totals.get(name)||{name,days:0,minutes:0};
      total.days+=l.days;total.minutes+=l.minutes;totals.set(name,total);
    }
    this.groups=[...totals.values()].sort((a,b)=>b.days-a.days||b.minutes-a.minutes);
  }
  code(e:PresenceEvent){
    if(e.statut==='EN_ATTENTE')return '?';
    return e.famille==='CONGE'?'C':e.famille==='SORTIE'?'S':e.portion==='MATIN'?'M':e.portion==='APRES_MIDI'?'PM':'A';
  }
  export(format:string){
    this.api.export(this.params,format).subscribe({next:b=>download(b,'presences-'+this.params['debut']+'.'+format),
      error:()=>this.error='Export impossible. Actualisez le rapport.'});
  }
}
