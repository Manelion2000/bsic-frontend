import { Component, HostListener, ElementRef, ViewChild, inject, OnInit, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { Observable, Subscription, timer, switchMap } from 'rxjs';
import { ExtractionsService, ExtractionConfiguration, ExtractionDetail, ExtractionEcriture, ExtractionLigne, ExtractionPage, OracleDetail, OracleEcriture, OracleEssai, OracleLigne } from '../../services/extractions.service';
import { extractErrorMessage } from '../../shared/error.utils';
import { SqlEditorComponent, SQL_MAX_LENGTH } from '../../shared/sql-editor/sql-editor.component';

type Action='prendre'|'executer'|'archiver'|'annuler'|'';
@Component({selector:'app-extractions',standalone:true,imports:[CommonModule,FormsModule,SqlEditorComponent],templateUrl:'./extractions.component.html',styleUrl:'./extractions.component.scss'})
export class ExtractionsComponent implements OnInit,OnDestroy {
  private api=inject(ExtractionsService);
  readonly sqlMaxLength=SQL_MAX_LENGTH;
  sqlPanels=new Set<string>();
  onSqlToggle(id:string,event:Event){if((event.target as HTMLDetailsElement).open)this.sqlPanels.add(id);else this.sqlPanels.delete(id);}
  @ViewChild('detailDialog',{static:true}) dialog!:ElementRef<HTMLDialogElement>;
  config?:ExtractionConfiguration; tab:'demandes'|'bibliotheque'='bibliotheque'; loading=false; opening=false; busy=false; error=''; dialogError=''; message='';
  requestPage?:ExtractionPage<ExtractionLigne>; queryPage?:ExtractionPage<OracleLigne>;
  search=''; state=''; departmentId=''; queryDepartmentId=''; archives=false;
  requestDetail?:ExtractionDetail; queryDetail?:OracleDetail; requestDraft?:ExtractionEcriture; queryDraft?:OracleEcriture;
  action:Action=''; motif=''; selectedQuery=''; choices:OracleLigne[]=[]; choicesLoading=false;
  essai={executeLe:'',environnement:'RECETTE',resultat:'SUCCES' as 'SUCCES'|'ECHEC',referenceVerification:'',lignes:null as number|null,commentaire:''};
  states=['NOUVELLE','EN_COURS','TERMINEE','ANNULEE']; types=['TEXTE','DATE','NOMBRE']; environments=['RECETTE','PRODUCTION','SECOURS','AUTRE'];
  private listSub?:Subscription; private detailSub?:Subscription; private choicesSub?:Subscription; private configSub?:Subscription;
  @ViewChild('draftForm') draftForm?:NgForm;
  private readonly requestsRoute=inject(ActivatedRoute,{optional:true})?.snapshot?.data?.['demandesExtraction']===true;
  private searchDelay?:Subscription;
  priority=''; overdue=false; frequency=''; recent=false; onlyFavorites=false;
  priorities=['NORMALE','HAUTE','URGENTE'];
  frequencies=['PONCTUELLE','QUOTIDIENNE','HEBDOMADAIRE','MENSUELLE','TRIMESTRIELLE','ANNUELLE'];
  favorites=new Set<string>();
  choiceSearch=''; sameDepartment=true; choicePage=0; choicePages=0;
  detecting=false; detectionMessage=''; private detectionSub?:Subscription;
  importing=false;
  private get favoritesKey(){return 'bsic.extractions.favoris.'+this.config?.moi.id;}
  private readFavorites(){
    this.favorites.clear();
    try {
      const ids:unknown=JSON.parse(localStorage.getItem(this.favoritesKey)||'[]');
      if(Array.isArray(ids))this.favorites=new Set(ids.filter(v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(v)).slice(0,60));
    }catch { /* Les préférences locales sont facultatives. */ }
  }
  toggleFavorite(id:string){
    if(this.favorites.has(id))this.favorites.delete(id);
    else if(this.favorites.size>=60){this.dialogError='La limite de 60 favoris est atteinte.';return;}
    else this.favorites.add(id);
    try {localStorage.setItem(this.favoritesKey,JSON.stringify([...this.favorites]));}
    catch {this.dialogError='Favoris disponibles uniquement pour cette session.';}
    if(this.onlyFavorites)this.reload();
  }
  resetFilters(){
    this.state=this.departmentId=this.queryDepartmentId=this.priority=this.search=this.frequency='';
    this.archives=this.onlyFavorites=this.recent=this.overdue=false;
    this.reload();
  }
  searchChanged(value:string){
    this.search=value;
    if(this.tab!=='bibliotheque')return;
    this.searchDelay?.unsubscribe();
    this.listSub?.unsubscribe();
    this.loading=false;
    if(!value.trim()){this.reload();return;}
    this.searchDelay=timer(300).subscribe(()=>this.reload());
  }
  late(row:ExtractionLigne){
    return !!row.echeance&&row.echeance<this.localDate()&&['NOUVELLE','EN_COURS'].includes(row.etat);
  }
  ngOnInit(){this.refresh();}
  ngOnDestroy(){this.searchDelay?.unsubscribe();this.detectionSub?.unsubscribe();this.configSub?.unsubscribe();this.listSub?.unsubscribe();this.detailSub?.unsubscribe();this.choicesSub?.unsubscribe();}
  refresh(){
    if(this.busy||!this.canDiscard())return;
    this.close(true);
    this.searchDelay?.unsubscribe();
    this.listSub?.unsubscribe();
    this.requestPage=undefined;
    this.queryPage=undefined;
    this.config=undefined;
    this.configSub?.unsubscribe();
    this.loading=true;
    this.error='';
    this.configSub=this.api.configuration().subscribe({
      next:c=>{
        if(this.requestsRoute ? !c.demander : !c.bibliotheque && !c.demander){
          this.loading=false;this.denied();return;
        }
        this.config=c;
        this.tab=this.requestsRoute||!c.bibliotheque?'demandes':'bibliotheque';
        if(this.tab==='bibliotheque')this.readFavorites();
        this.resetFilters();
      },
      error:e=>{
        this.loading=false;
        this.error=extractErrorMessage(e,'Accès indisponible.');
        if(e.status===401||e.status===403)this.denied();
      }
    });
  }
  reload(page=0){this.searchDelay?.unsubscribe();if(!this.config)return;this.listSub?.unsubscribe();this.loading=true;this.error='';
    if(this.tab==='demandes')this.listSub=this.api.requests({recherche:this.search,etat:this.state,departementId:this.departmentId,priorite:this.priority,retard:this.overdue,page,size:20}).subscribe({next:p=>{this.requestPage=p;this.loading=false;},error:e=>this.listError(e)});
    else if(this.onlyFavorites&&!this.favorites.size){
      this.queryPage={content:[],totalElements:0,totalPages:0,number:0,size:20};this.loading=false;
    }
    else this.listSub=this.api.library({recherche:this.search.trim(),departementId:this.queryDepartmentId,archivees:this.archives,frequence:this.frequency,recentes:this.recent,ids:this.onlyFavorites?[...this.favorites].join(','):'',page,size:20}).subscribe({next:p=>{this.queryPage=p;this.loading=false;},error:e=>this.listError(e)});
  }
  private listError(e:any){this.loading=false;this.error=extractErrorMessage(e,'Chargement impossible.');if(e.status===401||e.status===403)this.denied();}
  private denied(){this.listSub?.unsubscribe();this.searchDelay?.unsubscribe();this.favorites.clear();this.config=undefined;this.requestPage=undefined;this.queryPage=undefined;this.busy=false;this.message='';this.close(true);this.error='Votre compte ne dispose plus des droits de cet espace.';}
  get departments(){return [...new Map((this.config?.demandeurs||[]).map(d=>[d.departement.id,d.departement])).values()];}
  get draftRequester(){return this.config?.demandeurs.find(d=>d.id===this.requestDraft?.demandeurId);}
  get draftDepartmentRef(){if(this.requestDetail)return this.requestDetail.fiche.departement;return this.config?.gerer?this.draftRequester?.departement:this.config?.departement;}
  get draftDepartmentId(){return this.draftDepartmentRef?.id||'';}
  get draftDepartment(){return this.draftDepartmentRef?.nom||(this.config?.gerer?'Choisissez un demandeur':'Rattachement requis dans l’annuaire');}
  get requestServices(){return (this.config?.services||[]).filter(s=>s.departementId===this.draftDepartmentId);}
  get queryServices(){return (this.config?.services||[]).filter(s=>s.departementId===this.queryDraft?.departementId);}
  get requestServiceUnavailable(){return !!this.requestDraft?.serviceId&&!this.requestServices.some(s=>s.id===this.requestDraft?.serviceId);}
  get queryServiceUnavailable(){return !!this.queryDraft?.serviceId&&!this.queryServices.some(s=>s.id===this.queryDraft?.serviceId);}
  onRequesterChange(){if(!this.requestDraft)return;const service=this.config?.gerer?this.draftRequester?.service:this.config?.service;this.requestDraft.serviceId=this.requestServices.some(s=>s.id===service?.id)?service!.id:'';}
  onQueryDepartmentChange(){if(this.queryDraft)this.queryDraft.serviceId='';}
  newRequest(){if(!this.config?.demander||this.busy)return;this.reset();this.requestDraft={priorite:'NORMALE',titre:'',objectif:'',dateDemande:this.localDate(),demandeurId:this.config.gerer&&!this.config.demandeurs.some(u=>u.id===this.config?.moi.id)?'':this.config.moi.id,serviceId:'',echeance:null,periodeDebut:null,periodeFin:null,criteres:''};this.onRequesterChange();this.show();}
  editRequest(){
    const d=this.requestDetail;
    if(!d||d.fiche.etat!=='NOUVELLE'||this.busy)return;
    this.dialogError='';
    this.requestDraft={
      version:d.fiche.version,motif:'',priorite:d.fiche.priorite||'NORMALE',
      titre:d.fiche.titre,objectif:d.objectif,demandeurId:d.fiche.demandeur.id,
      serviceId:d.fiche.service?.id||'',dateDemande:d.fiche.dateDemande,
      echeance:d.fiche.echeance||null,periodeDebut:d.periodeDebut||null,
      periodeFin:d.periodeFin||null,criteres:d.criteres
    };
  }
  resetValidation(){
    if(this.queryDraft)this.queryDraft.validationConfirmee=false;
  }
  newQuery(){if(!this.config?.gerer||this.busy)return;this.reset();this.queryDraft={frequence:null,validationConfirmee:false,titre:'',motCle:'',objectif:'',dateValidation:'',departementId:'',serviceId:'',schemaCible:'',sqlTexte:'',parametres:[],motif:''};this.show();}
  openRequest(id:string){this.openDetail(this.api.request(id),'demande');}
  openQuery(id:string){this.openDetail(this.api.query(id),'requete');}
  private openDetail(source:Observable<any>,kind:'demande'|'requete'){if(this.busy)return;this.reset();this.opening=true;this.detailSub=source.subscribe({next:d=>{this.opening=false;if(kind==='demande')this.requestDetail=d;else this.queryDetail=d;this.show();},error:e=>{this.opening=false;this.error=extractErrorMessage(e,'Fiche inaccessible.');if(e.status===401||e.status===403)this.denied();}});}
  editQuery(clone=false){if(this.busy||!this.config?.gerer||!this.queryDetail)return;const q=this.queryDetail;
    this.queryDraft={categorie:q.fiche.categorie,source:q.fiche.source,frequence:q.fiche.frequence||null,validationConfirmee:false,titre:q.fiche.titre,motCle:q.fiche.motCle||'',objectif:q.fiche.objectif,dateValidation:'',departementId:q.fiche.departementDemandeur?.id||'',serviceId:q.fiche.serviceDemandeur?.id||'',schemaCible:q.schemaCible||'',sqlTexte:q.sqlTexte,parametres:structuredClone(q.parametres),version:clone?undefined:q.fiche.version,motif:''};if(clone)this.queryDetail=undefined;this.action='';this.dialogError='';
  }
  @HostListener('window:beforeunload',['$event'])
  beforeUnload(e:BeforeUnloadEvent){if(this.draftForm?.dirty){e.preventDefault();e.returnValue=true;}}
  private canDiscard(){return !this.draftForm?.dirty||window.confirm('Abandonner les modifications non enregistrées ?');}
  cancelEdit(){
    if(this.busy||!this.canDiscard())return;
    this.stopTools();
    if(this.queryDetail||this.requestDetail){this.queryDraft=undefined;this.requestDraft=undefined;this.dialogError='';}
    else this.close(true);
  }
  private stopTools(){
    this.detectionSub?.unsubscribe();this.detecting=false;this.detectionMessage='';this.importing=false;
  }
  detectParameters(){
    const draft=this.queryDraft;
    if(!draft?.sqlTexte||this.detecting||this.busy)return;
    const sql=draft.sqlTexte;
    this.detecting=true;this.detectionMessage='';this.dialogError='';
    this.detectionSub=this.api.detect(sql).subscribe({
      next:names=>{
        this.detecting=false;
        if(draft!==this.queryDraft||draft.sqlTexte!==sql){this.detectionMessage='Le SQL a changé. Relancez la détection.';return;}
        const existing=new Set(draft.parametres.map(p=>p.nom.trim().toLowerCase()));
        const missing=names.filter(name=>!existing.has(name));
        if(draft.parametres.length+missing.length>30){this.dialogError='Retirez les paramètres inutilisés avant la détection.';return;}
        for(const nom of missing)draft.parametres.push({nom,type:'TEXTE',description:''});
        if(missing.length){this.resetValidation();this.draftForm?.control.markAsDirty();}
        this.detectionMessage=names.length+' paramètre(s) détecté(s), '+missing.length+' ajouté(s). Vérifiez les types et les descriptions.';
      },
      error:e=>{this.detecting=false;this.dialogError=extractErrorMessage(e,'Analyse impossible.');if(e.status===401||e.status===403)this.denied();}
    });
  }
  async importSql(input:HTMLInputElement){
    const file=input.files?.[0],draft=this.queryDraft;
    input.value='';
    if(!file||!draft||this.busy||this.importing)return;
    this.dialogError='';
    if(!/\.sql$/i.test(file.name)||file.size>4*this.sqlMaxLength){this.dialogError='Sélectionnez un fichier .sql UTF-8 de 1 000 000 de caractères maximum.';return;}
    this.importing=true;
    try {
      const value=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if(this.queryDraft!==draft)return;
      if(!value.trim()||value.includes('\0')||value.length>this.sqlMaxLength){this.dialogError='Fichier vide, binaire ou trop long.';return;}
      if(draft.sqlTexte&&!window.confirm('Remplacer le SQL saisi par le contenu du fichier ?'))return;
      draft.sqlTexte=value;this.resetValidation();this.draftForm?.control.markAsDirty();this.detectionMessage='';
    }catch {if(this.queryDraft===draft)this.dialogError='Lecture impossible. Utilisez un fichier .sql encodé en UTF-8.';}
    finally {if(this.queryDraft===draft)this.importing=false;}
  }
  save(form:NgForm){if(this.busy||(!this.requestDraft&&!this.queryDraft))return;if(form.invalid){form.control.markAllAsTouched();this.dialogError='Complétez les champs obligatoires et vérifiez les dates.';return;}
    if(this.requestServiceUnavailable||this.queryServiceUnavailable){this.dialogError='Choisissez un service disponible du département demandeur, ou laissez le service non précisé.';return;}
    if(this.importing||this.detecting)return;
    if(!this.config?.suiviEditions){this.dialogError='Redémarrez le serveur mis à jour puis actualisez les droits.';return;}
    if(this.requestDraft){
      const d=this.requestDraft;
      const body={...d,echeance:d.echeance||null,periodeDebut:d.periodeDebut||null,periodeFin:d.periodeFin||null};
      this.perform(this.requestDetail?this.api.update(this.requestDetail.fiche.id,body):this.api.create(body),'demande');
    }else if(this.queryDraft){
      if(!this.config.catalogueValideUniquement){
        this.dialogError='Le serveur doit être mis à jour avant tout enregistrement de requête.';
        return;
      }
      const q=this.queryDraft;
      if(!q.dateValidation||q.dateValidation>this.localDate()||!q.validationConfirmee){
        this.dialogError='Indiquez la date de validation et confirmez que cette édition a été validée dans Oracle.';
        return;
      }
      const fiche=this.queryDetail?.fiche;
      this.perform(fiche?.archivee?this.api.restoreQuery(fiche.id,q):this.api.saveQuery(q,fiche?.id),'requete');
    }
  }
  addParameter(){
    if(this.queryDraft&&this.queryDraft.parametres.length<30){
      this.resetValidation();
      this.queryDraft.parametres.push({nom:'',type:'TEXTE',description:''});
      this.draftForm?.control.markAsDirty();
    }
  }
  removeParameter(index:number){
    this.resetValidation();
    this.queryDraft?.parametres.splice(index,1);
    this.draftForm?.control.markAsDirty();
  }
  begin(action:Action){if(this.busy)return;this.action=action;this.motif='';this.dialogError='';this.selectedQuery='';
    const d=new Date();this.essai={executeLe:this.localDateTime(d),environnement:'RECETTE',resultat:'SUCCES',referenceVerification:'',lignes:null,commentaire:''};
    if(action==='prendre'){this.choiceSearch='';this.sameDepartment=true;this.loadChoices();}
  }
  stopChoices(){
    this.choicesSub?.unsubscribe();this.choicesLoading=false;this.choices=[];this.selectedQuery='';
  }
  loadChoices(page=0,delay=0){
    this.stopChoices();this.choicesLoading=true;this.dialogError='';this.choicePages=0;
    const filters={recherche:this.choiceSearch.trim(),departementId:this.sameDepartment?this.requestDetail?.fiche.departement.id||'':'',
      archivees:false,page,size:12};
    const source=delay?timer(delay).pipe(switchMap(()=>this.api.library(filters))):this.api.library(filters);
    this.choicesSub=source.subscribe({
      next:p=>{this.choices=p.content;this.choicePage=p.number;this.choicePages=p.totalPages;this.choicesLoading=false;},
      error:e=>{this.choicesLoading=false;this.dialogError=extractErrorMessage(e,'Bibliothèque indisponible.');if(e.status===401||e.status===403)this.denied();}
    });
  }
  submitAction(form:NgForm){if(this.busy)return;
    if(!this.config?.suiviEditions){this.dialogError='Le serveur doit être mis à jour avant cette opération.';return;}
    if(form.invalid){form.control.markAllAsTouched();return;}const a=this.action;
    if(a==='prendre'&&this.requestDetail){
      const choice=this.choices.find(q=>q.id===this.selectedQuery);
      if(!choice||this.choicesLoading||!choice.verifiee||choice.archivee||!this.config?.suiviEditions){this.dialogError='Vérifiez la disponibilité du service et sélectionnez une édition validée.';return;}
      this.perform(this.api.take(this.requestDetail,choice.id,this.motif,choice.edition),'demande');
    }
    else if(a==='annuler'&&this.requestDetail)this.perform(this.api.cancel(this.requestDetail,this.motif),'demande');
    else if(a==='archiver'&&this.queryDetail&&this.config.catalogueValideUniquement)this.perform(this.api.queryAction(this.queryDetail,a,this.motif),'requete');
    else if(a==='executer'&&this.requestDetail){
      const time=new Date(this.essai.executeLe);if(Number.isNaN(time.getTime())){this.dialogError='Date d’exécution invalide.';return;}
      const input:OracleEssai={...this.essai,executeLe:time.toISOString(),lignes:this.essai.lignes??null,version:this.requestDetail.fiche.version};
      this.perform(this.api.execute(this.requestDetail,input),'demande');
    }
  }
  private perform(source:Observable<any>,kind:'demande'|'requete'){this.busy=true;this.dialogError='';this.detailSub=source.subscribe({next:d=>{this.busy=false;this.action='';this.requestDraft=undefined;this.queryDraft=undefined;if(kind==='demande')this.requestDetail=d;else this.queryDetail=d;this.stopTools();this.stopChoices();this.message='Enregistrement effectué.';
      if(kind==='requete')this.message=d.fiche.archivee?'Requête archivée.':'Édition validée enregistrée dans la bibliothèque.';
      this.reload();},error:e=>{this.busy=false;this.dialogError=extractErrorMessage(e,'Enregistrement impossible.');if(e.status===401||e.status===403)this.denied();}});}
  reloadDetail(){if(this.busy)return;if(this.queryDetail)this.openQuery(this.queryDetail.fiche.id);else if(this.requestDetail)this.openRequest(this.requestDetail.fiche.id);}
  async copySql(sql:string){try{await navigator.clipboard.writeText(sql);this.message='SQL copié.';}catch{this.dialogError='La copie automatique est indisponible. Sélectionnez le texte SQL pour le copier.';}}
  downloadSql(sql:string,title:string,edition:number){const fileName=title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^[.-]+|[.-]+$/g,'').slice(0,80)||'requete';const url=URL.createObjectURL(new Blob([sql],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`${fileName}-edition-${edition}.sql`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  label(value:string){const labels:Record<string,string>={ARCHIVAGE_APRES_ECHEC:'Retrait de la bibliothèque active',MODIFICATION:'Correction',NORMALE:'Normale',HAUTE:'Haute',URGENTE:'Urgente',PONCTUELLE:'Ponctuelle',QUOTIDIENNE:'Quotidienne',HEBDOMADAIRE:'Hebdomadaire',MENSUELLE:'Mensuelle',TRIMESTRIELLE:'Trimestrielle',ANNUELLE:'Annuelle',NOUVELLE:'Nouvelle',EN_COURS:'En cours',TERMINEE:'Terminée',ANNULEE:'Annulée',SUCCES:'Réussie',ECHEC:'Échec',PRISE_EN_CHARGE:'Prise en charge',EXECUTION_SUCCES:'Exécution réussie',EXECUTION_ECHEC:'Exécution en échec',CREATION:'Création',ANNULATION:'Annulation',RECETTE:'Recette',PRODUCTION:'Production',SECOURS:'Secours',AUTRE:'Autre'};return labels[value]||value;}
  close(force=false){if(this.busy||(!force&&!this.canDiscard()))return;this.dialog?.nativeElement.close();this.reset();}
  private reset(){this.stopTools();this.stopChoices();this.detailSub?.unsubscribe();this.requestDetail=undefined;this.queryDetail=undefined;this.requestDraft=undefined;this.queryDraft=undefined;this.action='';this.dialogError='';this.opening=false;this.choicesLoading=false;this.choices=[];this.sqlPanels.clear();}
  private show(){this.dialog.nativeElement.showModal();}
  localDate(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  private localDateTime(d:Date){return `${this.localDate(d)}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;}
}
