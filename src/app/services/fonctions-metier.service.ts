import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { API_BASE_URL } from './api.config';

export interface FonctionMetier {
  code: string;
  fonction: string;
  libelle: string;
  actif: boolean;
  version: number;
  affectations: number;
}
export interface TraceMetier {
  dateAction: string;
  acteur: string;
  action: string;
  libelle: string;
  utilisateur?: string;
}

@Injectable({providedIn: 'root'})
export class FonctionsMetierService {
  private http = inject(HttpClient);
  private url = API_BASE_URL + '/fonctions-metier';

  liste(gestion = false) {
    return this.http.get<FonctionMetier[]>(this.url, {params: {gestion}});
  }
  creer(fonction: string, libelle: string) {
    return this.http.post<FonctionMetier>(this.url, {fonction, libelle: libelle.trim()});
  }
  modifier(m: FonctionMetier, libelle: string, actif: boolean) {
    return this.http.put<FonctionMetier>(this.url + '/' + encodeURIComponent(m.code),
      {fonction: m.fonction, libelle: libelle.trim(), actif, version: m.version});
  }
  historique(code: string) {
    return this.http.get<TraceMetier[]>(this.url + '/' + encodeURIComponent(code) + '/historique');
  }
}
