import { CatalogueMatchingService } from './catalogue-matching.service';

describe('CatalogueMatchingService', () => {
  const candidate = {
    id: 'release-1',
    name: '30-24',
    packagingType: 'Carded blister',
    region: 'Worldwide',
    language: 'English',
    retailer: null,
    releaseDate: new Date('2007-01-01T00:00:00.000Z'),
    barcode: null,
    imageUrl: null,
    variant: {
      id: 'variant-1',
      name: 'Animated Debut',
      description: null,
      figure: {
        id: 'figure-1',
        name: 'Boba Fett (Animated Debut)',
        code: null,
        imageUrl: null,
        character: {
          id: 'character-1',
          name: 'Boba Fett',
          franchise: { id: 'franchise-1', name: 'Star Wars' },
        },
        line: {
          id: 'line-1',
          name: 'The 30th Anniversary Collection',
          manufacturer: { id: 'manufacturer-1', name: 'Hasbro' },
          franchise: { id: 'franchise-1', name: 'Star Wars' },
        },
      },
    },
  };

  let prisma: {
    productRelease: { findMany: jest.Mock };
    ownedFigure: { findMany: jest.Mock };
  };
  let service: CatalogueMatchingService;

  beforeEach(() => {
    prisma = {
      productRelease: { findMany: jest.fn().mockResolvedValue([candidate]) },
      figure: { findMany: jest.fn().mockResolvedValue([]) },
      ownedFigure: {
        findMany: jest.fn().mockResolvedValue([{ productReleaseId: 'release-1' }]),
      },
    };
    service = new CatalogueMatchingService(prisma as never);
  });

  it('marks an exact Product Release as owned for the authenticated user', async () => {
    const response = await service.match('user-1', [{
      manufacturer: 'Hasbro',
      franchiseName: 'Star Wars',
      lineName: 'The 30th Anniversary Collection',
      characterName: 'Boba Fett',
      figureName: 'Boba Fett (Animated Debut)',
      variantDescription: 'Animated Debut',
      productReleaseName: '30-24',
      packagingType: 'Carded blister',
      approximateYear: 2007,
    }]);

    expect(response.results[0].status).toBe('exact');
    expect(response.results[0].candidates[0].exactMatch).toBe(true);
    expect(response.results[0].candidates[0].owned).toBe(true);
    expect(prisma.ownedFigure.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          productReleaseId: { in: ['release-1'] },
        }),
      }),
    );
  });


  it('keeps duplicate exact candidates ambiguous instead of confirming ownership', async () => {
    prisma.productRelease.findMany.mockResolvedValue([
      candidate,
      { ...candidate, id: 'release-2' },
    ]);
    prisma.ownedFigure.findMany.mockResolvedValue([
      { productReleaseId: 'release-1' },
    ]);

    const response = await service.match('user-1', [{
      manufacturer: 'Hasbro',
      franchiseName: 'Star Wars',
      lineName: 'The 30th Anniversary Collection',
      characterName: 'Boba Fett',
      figureName: 'Boba Fett (Animated Debut)',
      variantDescription: 'Animated Debut',
      productReleaseName: '30-24',
      packagingType: 'Carded blister',
      approximateYear: 2007,
    }]);

    expect(response.results[0].status).toBe('possible');
    expect(response.results[0].candidates.every((item) => !item.exactMatch)).toBe(true);
  });

  it('does not declare an exact match when the Product Release name differs', async () => {
    const response = await service.match('user-1', [{
      manufacturer: 'Hasbro',
      franchiseName: 'Star Wars',
      lineName: 'The 30th Anniversary Collection',
      characterName: 'Boba Fett',
      figureName: 'Boba Fett (Animated Debut)',
      productReleaseName: '30-25',
    }]);

    expect(response.results[0].status).toBe('possible');
    expect(response.results[0].candidates[0].exactMatch).toBe(false);
  });


  it('reports a partial match when the figure exists but no Product Release is found', async () => {
    prisma.productRelease.findMany.mockResolvedValue([]);
    prisma.figure.findMany.mockResolvedValue([{
      id: 'figure-1',
      name: 'Boba Fett (Animated Debut)',
      code: null,
      imageUrl: null,
      character: candidate.variant.figure.character,
      line: candidate.variant.figure.line,
      variants: [{
        id: 'variant-1',
        name: 'Animated Debut',
        description: null,
        productReleases: [],
      }],
    }]);

    const response = await service.match('user-1', [{
      characterName: 'Boba Fett',
      figureName: 'Boba Fett (Animated Debut)',
      productReleaseName: 'Unknown release',
    }]);

    expect(response.results[0].status).toBe('partial');
    expect(response.results[0].candidates).toHaveLength(0);
    expect(response.results[0].figureCandidates).toHaveLength(1);
    expect(response.results[0].figureCandidates[0].variants[0].productReleases).toHaveLength(0);
  });

  it('returns no-match when there are no active catalogue candidates', async () => {
    prisma.productRelease.findMany.mockResolvedValue([]);

    const response = await service.match('user-1', [{
      figureName: 'Unknown figure',
    }]);

    expect(response.results[0].status).toBe('no-match');
    expect(response.results[0].candidates).toHaveLength(0);
    expect(prisma.ownedFigure.findMany).not.toHaveBeenCalled();
  });
});
