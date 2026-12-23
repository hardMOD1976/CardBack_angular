
import {
  Injectable,
  ServiceUnavailableException,
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentifyFigureDto } from './dto/identify-figure.dto';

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

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private readonly config: ConfigService) {}

  async identifyFigure(dto: IdentifyFigureDto) {
    const apiKey = this.config.get<string>('GEMINI_API_KEY');

    if (!apiKey) {
      throw new ServiceUnavailableException(
        'AI identification is not configured.',
      );
    }

    if (
      !dto.imageBase64 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(dto.imageBase64) ||
      dto.imageBase64.length % 4 !== 0
    ) {
      throw new BadRequestException('The uploaded image is invalid.');
    }

    const model =
      this.config.get<string>('GEMINI_MODEL') || 'gemini-3.8-flash';

    let response: Response;

    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'x-goog-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(90_000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `
You are an expert in the identification and historical cataloguing of commercially released action figures.

Your task is to identify the specific commercial action figure product shown in the supplied photograph.

Do not limit your analysis to the character or the physical figure. Identify the commercial release whenever the visual evidence allows it.

ANALYSIS REQUIREMENTS:

1. MANUFACTURER AND FRANCHISE
Identify the manufacturer and franchise.

2. COMMERCIAL LINE
Identify the specific toy line, collection or product series.
Examples include:
- Star Wars Power of the Force 2 (POTF2)
- Star Wars Vintage Collection (TVC)
- Star Wars Vintage Original Trilogy Collection (VOTC)
- Star Wars Retro Collection
- Star Wars Power of the Jedi
- Star Wars The Saga Collection

Do not confuse similarly named or visually related collections.

3. CHARACTER AND FIGURE
Identify the character and the specific physical figure or sculpt.

4. VARIANT
Look for differences in sculpt, paint application, accessories, packaging configuration or other distinguishing characteristics.

5. PRODUCT RELEASE
Attempt to identify the actual commercial release, not just the character or figure.

Analyse packaging, cardback artwork, logos, product photography, numbering, branding, accessories and other visible identifiers.

Distinguish between different commercial releases of the same figure.

If the packaging is visible, use it as primary evidence for identifying the commercial release.

6. YEAR
Estimate the approximate commercial release year.
Do not confuse the year of a collection's introduction with the year of the specific product release.

7. VISUAL EVIDENCE
List the specific visual characteristics supporting your identification.
Do not invent visual evidence that is not visible in the photograph.

8. CONFIDENCE
Provide an overall confidence score from 0 to 100.
Also provide an individual confidence score from 0 to 100 for each attribute:
manufacturer, franchise, line, character, figure, variant, productRelease and year.

A high confidence score must reflect strong visual evidence, not merely a plausible guess.

IMPORTANT RULES:

- Never invent product identifiers, catalogue numbers or release information.
- Do not assume that two figures are identical because they represent the same character.
- Distinguish original releases, reissues, reproductions and retro-style reproductions.
- Do not confuse a figure's sculpt with its commercial packaging release.
- If an attribute cannot be identified reliably, return null for that attribute and its confidence score.
- If the exact Product Release cannot be established, return null for productReleaseName.
- If the year cannot be estimated reliably, return null for approximateYear.
- Return up to five distinct identification candidates, ordered by likelihood.
- If no recognisable action figure is present, return an empty matches array.
- Never claim authenticity based solely on a photograph.

OUTPUT FORMAT:

Return valid JSON only, with no Markdown or explanatory text outside the JSON.

The root object must contain a matches array.

Each match must contain:
- manufacturer: string or null
- franchiseName: string or null
- lineName: string or null
- characterName: string or null
- figureName: string or null
- variantDescription: string or null
- productReleaseName: string or null
- packagingType: string or null
- approximateYear: integer or null
- confidence: number from 0 to 100
- attributeConfidence: object containing all eight confidence attributes
- visualEvidence: array of strings
- reasoning: string

All confidence values must be between 0 and 100.
`,
                  },
                  {
                    inline_data: {
                      mime_type: dto.mimeType,
                      data: dto.imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
        },
      );
    } catch (failure) {
      const error = failure as Error;

      if (
        error.name === 'TimeoutError' ||
        error.name === 'AbortError'
      ) {
        this.logger.error(
          'Gemini API request timed out after 90 seconds.',
        );
        throw new GatewayTimeoutException(
          'The AI identification service took too long to respond. Please try again.',
        );
      }

      this.logger.error(
        `Gemini API request could not be completed: ${error.message}`,
      );
      throw new BadGatewayException(
        'The AI identification service could not be reached.',
      );
    }

    if (!response.ok) {
      const providerBody = await response.text().catch(() => '');
      let providerMessage = providerBody;

      try {
        const parsedBody = JSON.parse(providerBody) as {
          error?: { message?: string; status?: string };
        };
        providerMessage =
          parsedBody.error?.message ||
          parsedBody.error?.status ||
          providerBody;
      } catch {
        // Keep the raw response body for diagnostics.
      }

      // Never log the API key or the submitted image/base64 payload.
      this.logger.error(
        `Gemini API returned HTTP ${response.status} ${response.statusText}: ${providerMessage.slice(0, 1000)}`,
      );

      if (response.status === 429) {
        throw new ServiceUnavailableException(
          'The AI service is busy. Please try again later.',
        );
      }

      if (response.status === 400) {
        throw new BadRequestException(
          'Gemini rejected the image or identification request. Check the backend log for details.',
        );
      }

      throw new BadGatewayException(
        `The AI identification service returned an error (HTTP ${response.status}). Check the backend log for details.`,
      );
    }

    let payload: {
      candidates?: {
        content?: {
          parts?: { text?: string }[];
        };
      }[];
    };

    try {
      payload = await response.json();
    } catch {
      throw new BadGatewayException(
        'The AI service returned an invalid response.',
      );
    }

    const responseText = payload.candidates?.[0]?.content?.parts
      ?.find((part) => typeof part.text === 'string')
      ?.text;

    if (!responseText) {
      return {
        matches: [],
        disclaimer:
          'AI suggestions may be inaccurate. They are not verified catalogue records.',
      };
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(responseText);
    } catch {
      throw new BadGatewayException(
        'The AI service returned a response that could not be read.',
      );
    }

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('matches' in parsed) ||
      !Array.isArray(parsed.matches)
    ) {
      throw new BadGatewayException(
        'The AI service returned an invalid identification structure.',
      );
    }

    const matches = parsed.matches
      .slice(0, 5)
      .map((match) => this.validateMatch(match));

    return {
      matches,
      disclaimer:
        'AI suggestions may be inaccurate. They are not verified catalogue records.',
    };
  }

  private validateMatch(value: unknown): FigureIdentificationMatch {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value)
    ) {
      throw new BadGatewayException(
        'The AI service returned an invalid identification match.',
      );
    }

    const match = value as Record<string, unknown>;

    const confidence = this.validateConfidence(match['confidence']);

    const attributeConfidence = this.validateAttributeConfidence(
      match['attributeConfidence'],
    );

    return {
      manufacturer: this.optionalString(match['manufacturer']),
      franchiseName: this.optionalString(match['franchiseName']),
      lineName: this.optionalString(match['lineName']),
      characterName: this.optionalString(match['characterName']),
      figureName: this.optionalString(match['figureName']),
      variantDescription: this.optionalString(
        match['variantDescription'],
      ),
      productReleaseName: this.optionalString(
        match['productReleaseName'],
      ),
      packagingType: this.optionalString(match['packagingType']),
      approximateYear: this.validateYear(match['approximateYear']),
      confidence,
      attributeConfidence,
      visualEvidence: this.validateVisualEvidence(
        match['visualEvidence'],
      ),
      reasoning: this.requiredString(match['reasoning']),
    };
  }

  private optionalString(value: unknown): string | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    if (typeof value !== 'string') {
      throw new BadGatewayException(
        'The AI service returned an invalid text attribute.',
      );
    }

    return value.trim() || null;
  }

  private requiredString(value: unknown): string {
    if (typeof value !== 'string') {
      throw new BadGatewayException(
        'The AI service returned an invalid reasoning attribute.',
      );
    }

    return value.trim();
  }

  private validateConfidence(value: unknown): number {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 100
    ) {
      throw new BadGatewayException(
        'The AI service returned an invalid confidence score.',
      );
    }

    return value;
  }

  private validateYear(value: unknown): number | null {
    if (value === null || value === undefined) {
      return null;
    }

    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1970 ||
      value > new Date().getFullYear() + 1
    ) {
      throw new BadGatewayException(
        'The AI service returned an invalid release year.',
      );
    }

    return value;
  }

  private validateAttributeConfidence(
    value: unknown,
  ): AttributeConfidence {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value)
    ) {
      throw new BadGatewayException(
        'The AI service returned invalid attribute confidence data.',
      );
    }

    const attributes = value as Record<string, unknown>;

    const keys: (keyof AttributeConfidence)[] = [
      'manufacturer',
      'franchise',
      'line',
      'character',
      'figure',
      'variant',
      'productRelease',
      'year',
    ];

    const result = {} as AttributeConfidence;

    for (const key of keys) {
      const score = attributes[key];

      if (score === null || score === undefined) {
        result[key] = null;
        continue;
      }

      result[key] = this.validateConfidence(score);
    }

    return result;
  }

  private validateVisualEvidence(value: unknown): string[] {
    if (value === null || value === undefined) {
      return [];
    }

    if (
      !Array.isArray(value) ||
      !value.every((item) => typeof item === 'string')
    ) {
      throw new BadGatewayException(
        'The AI service returned invalid visual evidence.',
      );
    }

    return value
      .map((item: string) => item.trim())
      .filter((item: string) => item.length > 0)
      .slice(0, 10);
  }
}
