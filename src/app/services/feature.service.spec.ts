import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FeatureService } from './feature.service';

describe('FeatureService', () => {
  it('réessaie après une panne et mutualise les appels simultanés puis les succès', () => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    const service = TestBed.inject(FeatureService);
    const http = TestBed.inject(HttpTestingController);
    const url = '/api/public/features';
    service.load().subscribe(flags => expect(flags.habilitations).toBeFalse());
    http.expectOne(url).flush(null, {status: 503, statusText: 'Unavailable'});
    expect(service.isEnabled('habilitations')).toBeFalse();

    service.load().subscribe();
    service.load().subscribe();
    http.expectOne(url).flush({habilitations: true});
    expect(service.isEnabled('habilitations')).toBeTrue();
    service.load().subscribe(flags => expect(flags.habilitations).toBeTrue());
    http.expectNone(url);
    http.verify();
  });
});
