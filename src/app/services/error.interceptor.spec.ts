import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AnnuaireService } from './annuaire.service';
import { errorInterceptor } from './error.interceptor';
import { ErrorService } from './error.service';
import { extractErrorMessage } from '../shared/error.utils';

describe('Gestion des erreurs HTTP', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({providers: [
      provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting()
    ]});
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('laisse le composant signaler les filtres indisponibles sans fenêtre en double', () => {
    const show = spyOn(TestBed.inject(ErrorService), 'show');
    const onError = jasmine.createSpy();
    TestBed.inject(AnnuaireService).getPublicDepartements().subscribe({error: onError});
    TestBed.inject(HttpTestingController).expectOne('/api/public/annuaires/departements')
      .flush(null, {status: 500, statusText: 'Internal Server Error'});
    expect(onError).toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('remplace les erreurs serveur par un message lisible sans exposer de détails techniques', () => {
    const show = spyOn(TestBed.inject(ErrorService), 'show');
    TestBed.inject(HttpClient).get('/api/public/features').subscribe({error: () => {}});
    TestBed.inject(HttpTestingController).expectOne('/api/public/features')
      .flush('SQL error', {status: 500, statusText: 'Internal Server Error'});
    expect(show).toHaveBeenCalledWith('Le service est temporairement indisponible. Réessayez dans quelques instants.');
  });

  it('conserve les messages de validation utiles', () => {
    const error = new HttpErrorResponse({status: 400, error: {message: 'Nom obligatoire'}});
    expect(extractErrorMessage(error, 'Erreur')).toBe('Nom obligatoire');
  });
});
