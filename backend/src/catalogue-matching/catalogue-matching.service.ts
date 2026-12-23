import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogueIdentificationDto } from './dto/match-catalogue.dto';

type CatalogueCandidate = {
  id: string;
  name: string;
  packagingType: string | null;
  region: string | null;
  language: string | null;
  retailer: string | null;
  releaseDate: Date | null;
  barcode: string | null;
  imageUrl: string | null;
  variant: {
    id: string;
    name: string | null;
    description: string | null;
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
};

@Injectable()
export class CatalogueMatchingService {
  constructor(private readonly prisma: PrismaService) {}

  async match(userId: string, matches: CatalogueIdentificationDto[]) {
    const results: Array<{
      identification: CatalogueIdentificationDto;
      status: 'exact' | 'possible' | 'partial' | 'no-match';
      candidates: Array<Record<string, unknown>>;
      figureCandidates: Array<Record<string, unknown>>;
    }> = [];

    for (const identification of matches) {
      const [candidates, figureCandidates] = await Promise.all([
        this.findCandidates(identification),
        this.findFigureCandidates(identification),
      ]);
      const ranked = candidates
        .map((candidate) => ({
          candidate,
          exact: this.isExactReleaseMatch(identification, candidate),
          matchedAttributes: this.getMatchedAttributes(identification, candidate),
        }))
        .sort((a, b) => {
          if (a.exact !== b.exact) return a.exact ? -1 : 1;
          return b.matchedAttributes.length - a.matchedAttributes.length;
        })
        .slice(0, 10);

      const exactCandidateCount = ranked.filter((item) => item.exact).length;
      const hasUnambiguousExactMatch = exactCandidateCount === 1;

      const releaseIds = ranked.map(({ candidate }) => candidate.id);
      const owned = releaseIds.length
        ? await this.prisma.ownedFigure.findMany({
            where: {
              userId,
              deletedAt: null,
              productReleaseId: { in: releaseIds },
            },
            select: { productReleaseId: true },
          })
        : [];

      const ownedIds = new Set(owned.map((entry) => entry.productReleaseId));
      const candidateResults = ranked.map(({ candidate, exact, matchedAttributes }) => ({
        id: candidate.id,
        name: candidate.name,
        packagingType: candidate.packagingType,
        region: candidate.region,
        language: candidate.language,
        retailer: candidate.retailer,
        releaseYear: candidate.releaseDate?.getUTCFullYear() ?? null,
        barcode: candidate.barcode,
        imageUrl: candidate.imageUrl,
        owned: ownedIds.has(candidate.id),
        exactMatch: exact && hasUnambiguousExactMatch,
        matchedAttributes,
        variant: {
          id: candidate.variant.id,
          name: candidate.variant.name,
          figure: {
            id: candidate.variant.figure.id,
            name: candidate.variant.figure.name,
            code: candidate.variant.figure.code,
            imageUrl: candidate.variant.figure.imageUrl,
            character: {
              id: candidate.variant.figure.character.id,
              name: candidate.variant.figure.character.name,
              franchise: candidate.variant.figure.character.franchise,
            },
            line: {
              id: candidate.variant.figure.line.id,
              name: candidate.variant.figure.line.name,
              manufacturer: candidate.variant.figure.line.manufacturer,
              franchise: candidate.variant.figure.line.franchise,
            },
          },
        },
      }));

      results.push({
        identification,
        status: candidateResults.some((candidate) => candidate.exactMatch)
          ? 'exact'
          : candidateResults.length
            ? 'possible'
            : figureCandidates.length
              ? 'partial'
              : 'no-match',
        candidates: candidateResults,
        figureCandidates,
      });
    }

    return { results };
  }

  private async findCandidates(
    identification: CatalogueIdentificationDto,
  ): Promise<CatalogueCandidate[]> {
    const anchors: Prisma.ProductReleaseWhereInput[] = [];

    const releaseName = this.clean(identification.productReleaseName);
    const figureName = this.clean(identification.figureName);
    const characterName = this.clean(identification.characterName);

    if (releaseName) {
      anchors.push({ name: { contains: releaseName, mode: 'insensitive' } });
    }
    if (figureName) {
      anchors.push({
        variant: {
          figure: { name: { contains: figureName, mode: 'insensitive' } },
        },
      });
    }
    if (characterName) {
      anchors.push({
        variant: {
          figure: {
            character: { name: { contains: characterName, mode: 'insensitive' } },
          },
        },
      });
    }

    if (!anchors.length) return [];

    return this.prisma.productRelease.findMany({
      where: {
        deletedAt: null,
        OR: anchors,
        variant: {
          deletedAt: null,
          figure: {
            deletedAt: null,
            character: {
              deletedAt: null,
              franchise: { deletedAt: null },
            },
            line: {
              deletedAt: null,
              manufacturer: { deletedAt: null },
              franchise: { deletedAt: null },
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        packagingType: true,
        region: true,
        language: true,
        retailer: true,
        releaseDate: true,
        barcode: true,
        imageUrl: true,
        variant: {
          select: {
            id: true,
            name: true,
            description: true,
            figure: {
              select: {
                id: true,
                name: true,
                code: true,
                imageUrl: true,
                character: {
                  select: {
                    id: true,
                    name: true,
                    franchise: { select: { id: true, name: true } },
                  },
                },
                line: {
                  select: {
                    id: true,
                    name: true,
                    manufacturer: { select: { id: true, name: true } },
                    franchise: { select: { id: true, name: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
      take: 100,
    }) as Promise<CatalogueCandidate[]>;
  }


  private async findFigureCandidates(
    identification: CatalogueIdentificationDto,
  ) {
    const anchors: Prisma.FigureWhereInput[] = [];
    const figureName = this.clean(identification.figureName);
    const characterName = this.clean(identification.characterName);

    if (figureName) {
      anchors.push({ name: { contains: figureName, mode: 'insensitive' } });
    }
    if (characterName) {
      anchors.push({
        character: {
          name: { contains: characterName, mode: 'insensitive' },
        },
      });
    }
    if (!anchors.length) return [];

    const figures = await this.prisma.figure.findMany({
      where: {
        deletedAt: null,
        OR: anchors,
        character: {
          deletedAt: null,
          franchise: { deletedAt: null },
        },
        line: {
          deletedAt: null,
          manufacturer: { deletedAt: null },
          franchise: { deletedAt: null },
        },
      },
      select: {
        id: true,
        name: true,
        code: true,
        imageUrl: true,
        character: {
          select: {
            id: true,
            name: true,
            franchise: { select: { id: true, name: true } },
          },
        },
        line: {
          select: {
            id: true,
            name: true,
            manufacturer: { select: { id: true, name: true } },
            franchise: { select: { id: true, name: true } },
          },
        },
        variants: {
          where: { deletedAt: null },
          select: {
            id: true,
            name: true,
            description: true,
            productReleases: {
              where: { deletedAt: null },
              select: { id: true, name: true },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
      take: 20,
    });

    return figures.map((figure) => ({
      id: figure.id,
      name: figure.name,
      code: figure.code,
      imageUrl: figure.imageUrl,
      character: figure.character,
      line: figure.line,
      variants: figure.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        description: variant.description,
        productReleases: variant.productReleases,
      })),
    }));
  }

  private isExactReleaseMatch(
    identification: CatalogueIdentificationDto,
    candidate: CatalogueCandidate,
  ): boolean {
    const required: Array<[string | null | undefined, string]> = [
      [identification.productReleaseName, candidate.name],
      [identification.figureName, candidate.variant.figure.name],
      [identification.characterName, candidate.variant.figure.character.name],
      [identification.lineName, candidate.variant.figure.line.name],
      [identification.manufacturer, candidate.variant.figure.line.manufacturer.name],
      [identification.franchiseName, candidate.variant.figure.character.franchise.name],
    ];

    // Product Release and figure identity are mandatory to avoid declaring
    // ownership from a character-only or line-only resemblance.
    if (
      !this.clean(identification.productReleaseName) ||
      !this.clean(identification.figureName)
    ) {
      return false;
    }

    const releaseYear = candidate.releaseDate?.getUTCFullYear() ?? null;
    const yearMatches =
      identification.approximateYear == null ||
      (releaseYear !== null &&
        Math.abs(identification.approximateYear - releaseYear) <= 1);

    const packagingMatches =
      !this.clean(identification.packagingType) ||
      this.clean(identification.packagingType) ===
        this.clean(candidate.packagingType);

    const variantText =
      candidate.variant.description ?? candidate.variant.name;
    const variantMatches =
      !this.clean(identification.variantDescription) ||
      this.clean(identification.variantDescription) === this.clean(variantText);

    return (
      yearMatches &&
      packagingMatches &&
      variantMatches &&
      required.every(([expected, actual]) => {
        const normalized = this.clean(expected);
        return !normalized || normalized === this.clean(actual);
      })
    );
  }

  private getMatchedAttributes(
    identification: CatalogueIdentificationDto,
    candidate: CatalogueCandidate,
  ): string[] {
    const values: Array<[string, string | null | undefined, string | null | undefined]> = [
      ['productRelease', identification.productReleaseName, candidate.name],
      ['figure', identification.figureName, candidate.variant.figure.name],
      ['character', identification.characterName, candidate.variant.figure.character.name],
      ['line', identification.lineName, candidate.variant.figure.line.name],
      ['manufacturer', identification.manufacturer, candidate.variant.figure.line.manufacturer.name],
      ['franchise', identification.franchiseName, candidate.variant.figure.character.franchise.name],
      ['packaging', identification.packagingType, candidate.packagingType],
      ['variant', identification.variantDescription, candidate.variant.description ?? candidate.variant.name],
    ];

    return values
      .filter(([_, expected, actual]) => {
        const normalizedExpected = this.clean(expected);
        const normalizedActual = this.clean(actual);
        return Boolean(
          normalizedExpected &&
          normalizedActual &&
          (normalizedExpected === normalizedActual ||
            normalizedActual.includes(normalizedExpected) ||
            normalizedExpected.includes(normalizedActual)),
        );
      })
      .map(([attribute]) => attribute);
  }

  private clean(value: string | null | undefined): string {
    return (value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }
}
