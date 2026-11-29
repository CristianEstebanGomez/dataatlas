import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InMemoryCache } from '@apollo/client';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { AppComponent } from './app';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApollo(() => ({
          link: inject(HttpLink).create({ uri: '/graphql' }),
          cache: new InMemoryCache(),
        })),
      ],
    }).compileComponents();
  });

  it('creates DataAtlas shell with GIS + SQL header', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('DataAtlas');
    expect(compiled.textContent).toContain('Spatial Atlas');
    expect(compiled.textContent).toContain('NL→SQL Studio');
  });
});
