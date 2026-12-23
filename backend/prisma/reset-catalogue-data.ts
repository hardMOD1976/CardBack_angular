import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const CONFIRMATION = 'DELETE_CATALOGUE_COLLECTIONS_WISHLISTS';

const catalogueTables = [
  'manufacturers',
  'franchises',
  'lines',
  'characters',
  'figures',
  'variants',
  'productReleases',
  'ownedFigures',
  'wishlistEntries',
] as const;

async function getCounts() {
  const [
    manufacturers,
    franchises,
    lines,
    characters,
    figures,
    variants,
    productReleases,
    ownedFigures,
    wishlistEntries,
    users,
    passwordResetTokens,
  ] = await Promise.all([
    prisma.manufacturer.count(),
    prisma.franchise.count(),
    prisma.line.count(),
    prisma.character.count(),
    prisma.figure.count(),
    prisma.variant.count(),
    prisma.productRelease.count(),
    prisma.ownedFigure.count(),
    prisma.wishlistEntry.count(),
    prisma.user.count(),
    prisma.passwordResetToken.count(),
  ]);

  return {
    manufacturers,
    franchises,
    lines,
    characters,
    figures,
    variants,
    productReleases,
    ownedFigures,
    wishlistEntries,
    users,
    passwordResetTokens,
  };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const parsedUrl = new URL(databaseUrl);
  const databaseHost = parsedUrl.hostname;
  const databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ''));

  console.log('Cardback demo-data reset');
  console.log(`Database host: ${databaseHost}`);
  console.log(`Database name: ${databaseName || '(not specified)'}`);
  console.log('No database credentials will be printed.');

  const before = await getCounts();

  console.log('\nCurrent row counts:');
  console.table(before);

  if (!process.argv.includes('--execute')) {
    console.log(
      '\nDRY RUN ONLY. No data has been changed. Add --execute and set the three safety environment variables documented in prisma/RESET-DEMO-DATA.md to perform the reset.',
    );
    return;
  }

  if (process.env.CARD_RESET_DATABASE_HOST !== databaseHost) {
    throw new Error(
      'Safety check failed: CARD_RESET_DATABASE_HOST must exactly match the DATABASE_URL hostname.',
    );
  }

  if (process.env.CARD_RESET_DATABASE_NAME !== databaseName) {
    throw new Error(
      'Safety check failed: CARD_RESET_DATABASE_NAME must exactly match the database name in DATABASE_URL.',
    );
  }

  if (process.env.CARD_RESET_CONFIRMATION !== CONFIRMATION) {
    throw new Error(
      `Safety check failed: set CARD_RESET_CONFIRMATION to ${CONFIRMATION} to confirm this destructive operation.`,
    );
  }

  const deleted = await prisma.$transaction(
    async (tx) => {
      // Remove dependent records first to satisfy foreign-key constraints.
      const ownedFigures = await tx.ownedFigure.deleteMany();
      const wishlistEntries = await tx.wishlistEntry.deleteMany();
      const productReleases = await tx.productRelease.deleteMany();
      const variants = await tx.variant.deleteMany();
      const figures = await tx.figure.deleteMany();
      const characters = await tx.character.deleteMany();
      const lines = await tx.line.deleteMany();
      const franchises = await tx.franchise.deleteMany();
      const manufacturers = await tx.manufacturer.deleteMany();

      const usersAfter = await tx.user.count();
      const passwordResetTokensAfter = await tx.passwordResetToken.count();

      if (usersAfter !== before.users) {
        throw new Error('User count changed unexpectedly. Rolling back reset.');
      }

      if (passwordResetTokensAfter !== before.passwordResetTokens) {
        throw new Error(
          'Password reset token count changed unexpectedly. Rolling back reset.',
        );
      }

      return {
        manufacturers: manufacturers.count,
        franchises: franchises.count,
        lines: lines.count,
        characters: characters.count,
        figures: figures.count,
        variants: variants.count,
        productReleases: productReleases.count,
        ownedFigures: ownedFigures.count,
        wishlistEntries: wishlistEntries.count,
      };
    },
    { timeout: 60_000 },
  );

  const after = await getCounts();

  for (const table of catalogueTables) {
    if (after[table] !== 0) {
      throw new Error(`Reset verification failed: ${table} still contains rows.`);
    }
  }

  if (
    after.users !== before.users ||
    after.passwordResetTokens !== before.passwordResetTokens
  ) {
    throw new Error(
      'Reset verification failed: user accounts or password reset tokens changed.',
    );
  }

  console.log('\nDeleted rows:');
  console.table(deleted);
  console.log('\nVerified final row counts:');
  console.table(after);
  console.log(
    '\nReset completed. User accounts, roles, credentials and password reset tokens were preserved.',
  );
}

main()
  .catch((error: unknown) => {
    console.error('\nCatalogue reset failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
