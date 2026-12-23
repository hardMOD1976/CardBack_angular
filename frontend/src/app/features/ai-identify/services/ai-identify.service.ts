
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

import { environment } from '../../../../environments/environment';

export interface AttributeConfidence {
  manufacturer: number | null;
  franchise: number | null;
  line: number | null;
  character: number | null;
  figure: number | null;
  variant: number | null;
  productRelease: number | null;
  year: number | null;
}

export interface FigureIdentificationMatch {
  manufacturer: string | null;
  franchiseName: string | null;
  lineName: string | null;
  characterName: string | null;
  figureName: string | null;
  variantDescription: string | null;
  productReleaseName: string | null;
  packagingType: string | null;
  approximateYear: number | null;
  confidence: number;
  attributeConfidence: AttributeConfidence;
  visualEvidence: string[];
  reasoning: string;
}

export interface CatalogueCandidate {
  id: string;
  name: string;
  packagingType: string | null;
  region: string | null;
  language: string | null;
  retailer: string | null;
  releaseYear: number | null;
  barcode: string | null;
  imageUrl: string | null;
  owned: boolean;
  exactMatch: boolean;
  matchedAttributes: string[];
  variant: {
    id: string;
    name: string | null;
    figure: {
      id: string;
      name: string;
      code: string | null;
      imageUrl: string | null;
      character: {
        id: string;
        name: string;
        franchise: { id: string; name: string };
      };
      line: {
        id: string;
        name: string;
        manufacturer: { id: string; name: string };
        franchise: { id: string; name: string };
      };
    };
  };
}

export interface CatalogueFigureCandidate {
  id: string;
  name: string;
  code: string | null;
  imageUrl: string | null;
  character: {
    id: string;
    name: string;
    franchise: { id: string; name: string };
  };
  line: {
    id: string;
    name: string;
    manufacturer: { id: string; name: string };
    franchise: { id: string; name: string };
  };
  variants: Array<{
    id: string;
    name: string | null;
    description: string | null;
    productReleases: Array<{ id: string; name: string }>;
  }>;
}

export interface CatalogueMatchResult {
  identification: FigureIdentificationMatch;
  status: 'exact' | 'possible' | 'partial' | 'no-match';
  candidates: CatalogueCandidate[];
  figureCandidates: CatalogueFigureCandidate[];
}

export interface CatalogueMatchingResponse {
  results: CatalogueMatchResult[];
}

export interface FigureIdentificationResponse {
  matches: FigureIdentificationMatch[];
  disclaimer: string;
}

@Injectable({
  providedIn: 'root',
})
export class AiIdentifyService {
  private readonly http = inject(HttpClient);

  identify(imageBase64: string, mimeType: string) {
    return this.http.post<FigureIdentificationResponse>(
      `${environment.apiUrl}/ai/identify-figure`,
      {
        imageBase64,
        mimeType,
      },
    );
  }

  matchCatalogue(matches: FigureIdentificationMatch[]) {
    return this.http.post<CatalogueMatchingResponse>(
      `${environment.apiUrl}/catalogue-matching`,
      { matches },
    );
  }
}
