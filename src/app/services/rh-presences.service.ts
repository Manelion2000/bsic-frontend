import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {API_BASE_URL} from './api.config';
import {RhCircuitDto} from './rh-demandes.service';

export type Family='SORTIE'|'ABSENCE';
export interface Category {code:string;famille:Family;libelle:string;obligatoire:boolean;quota:number|null;delai:number;active:boolean}
export interface Options {admin:boolean;reporting:boolean;categories:Category[];collegues:{id:string;nom:string}[]}
export interface Notice {famille:Family;dossier:string;texte:string;cree_le:string;lue:boolean}
export interface Agent {id:string;nom:string;direction:string;service:string;agence:string}
export interface PresenceEvent {
  id:string;agent:string;famille:Family|'CONGE';statut:string;debut:string;fin:string;portion?:string;depart?:string;
  retourPrevu?:string;retourEffectif?:string;jours:number;minutes:number;enCours:boolean;retard:boolean;
  delaiMinutes:number|null;depasse:boolean;bloque:boolean;etape?:string;
}
export interface Agenda {agents:Agent[];demandes:PresenceEvent[]}
export interface Presence {
  categorie:string;libelle:string;portion?:string;depart?:string;retourPrevu?:string;retourEffectif?:string;
  interimaireId?:string;interimaire?:string;piece?:string;origine?:string;joursOuvres:number;
}
export interface Dossier {
  famille:Family;id?:string;nomCompletDemandeur?:string;motif?:string;statutValidation?:string;circuit?:RhCircuitDto;
  dateDebut?:string;dateFin?:string;dateSortie?:string;presence?:Presence;commentaireValidation?:string;nombreJours?:number;
  typeStructure?:string;idDirection?:string;idService?:string;idAgence?:string;nomDirection?:string;nomService?:string;nomAgence?:string;
}
export interface Verification {id:string;agent:string;statut:string;type:string;debut:string;fin:string;decision?:string}
export const dayString=(d:Date)=>d.toISOString().slice(0,10);
export const clock=(v?:string)=>v?.slice(0,5)||'';
export function duration(a:string,b:string){
  const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
  return a&&b?Math.max(0,minutes(b)-minutes(a)):0;
}
export function hours(value:number){
  return Math.floor(value/60)+' h '+String(value%60).padStart(2,'0');
}
export function label(v?:string){
  const names:Record<string,string>={SORTIE:'Sortie',ABSENCE:'Absence',CONGE:'Congé',EN_ATTENTE:'En attente',A_CORRIGER:'À corriger',
    VALIDEE:'Approuvée',REJETEE:'Refusée',ANNULEE:'Annulée',MATIN:'Matin',APRES_MIDI:'Après-midi',JOURNEE:'Journée entière'};
  return v?names[v]||v:'';
}
export function download(blob:Blob,name:string){
  const anchor=document.createElement('a');
  anchor.href=URL.createObjectURL(blob);anchor.download=name;anchor.click();
  setTimeout(()=>URL.revokeObjectURL(anchor.href),2000);
}

@Injectable({providedIn:'root'})
export class RhPresencesService {
  private http=inject(HttpClient);
  private url=API_BASE_URL+'/presences';
  options(){return this.http.get<Options>(this.url+'/options');}
  categories(data:Category){return this.http.put<void>(this.url+'/categories',data);}
  alerts(){return this.http.get<Notice[]>(this.url+'/alertes');}
  read(){return this.http.put<void>(this.url+'/alertes/lues',null);}
  working(debut:string,fin:string,portion:string){return this.http.get<number>(this.url+'/jours-ouvres',{params:{debut,fin,portion}});}
  create(family:Family,data:object){
    return this.http.post<Dossier>(API_BASE_URL+(family==='SORTIE'?'/autorisation-sorties':'/autorisations-absence'),data);
  }
  private path(d:Dossier){return this.url+'/'+d.famille+'/'+encodeURIComponent(d.id!);}
  correct(d:Dossier,commentaire:string){return this.http.put<void>(this.path(d)+'/correction',{etape:d.circuit!.etapeCourante,commentaire});}
  cancel(d:Dossier){return this.http.put<void>(this.path(d)+'/annulation',null);}
  piece(d:Dossier){return this.http.get(this.path(d)+'/piece',{responseType:'blob'});}
  returned(d:Dossier){return this.http.put<void>(this.url+'/sorties/'+encodeURIComponent(d.id!)+'/retour',null);}
  verify(type:string,id:string){return this.http.get<Verification>(this.url+'/'+encodeURIComponent(type)+'/'+encodeURIComponent(id)+'/verification');}
  agenda(params:Record<string,string>){return this.http.get<Agenda>(this.url+'/agenda',{params});}
  export(params:Record<string,string>,format:string){return this.http.get(this.url+'/export',{params:{...params,format},responseType:'blob'});}
}
