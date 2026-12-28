import {Injectable, inject} from '@angular/core';
import {HttpClient, HttpHeaders} from '@angular/common/http';
import {API_BASE_URL} from './api.config';

export interface SignatureStatus { presente: boolean; miseAJour: string | null; empreinte: string | null; qualite?: string; }

export function signatureHeaders(empreinte?: string | null) {
  return empreinte ? new HttpHeaders({'X-Signature-SHA256': empreinte}) : new HttpHeaders();
}

@Injectable({providedIn: 'root'})
export class SignatureService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE_URL}/me/signature`;
  status() { return this.http.get<SignatureStatus>(this.url); }
  image(empreinte?: string | null) { return this.http.get(`${this.url}/image`, {responseType: 'blob', headers: signatureHeaders(empreinte)}); }
  preview(file: File) { const data = new FormData(); data.append('file', file); return this.http.post(`${this.url}/preview`, data, {responseType: 'blob'}); }
  upload(file: File) { const data = new FormData(); data.append('file', file); return this.http.put<SignatureStatus>(this.url, data); }
  remove() { return this.http.delete<void>(this.url); }
}
