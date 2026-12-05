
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
}
