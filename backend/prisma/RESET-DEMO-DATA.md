# Safe demo-data reset

This utility clears Cardback catalogue data and all collection/wishlist entries while preserving user accounts and authentication data.

## Data affected

The script permanently deletes all rows (including soft-deleted rows) from:

- `OwnedFigure`
- `WishlistEntry`
- `ProductRelease`
- `Variant`
- `Figure`
- `Character`
- `Line`
- `Franchise`
- `Manufacturer`

It does **not** delete or update:

- `User` records, including usernames, password hashes, roles and refresh-token hashes
- `PasswordResetToken` records
- Prisma schema or migration history

The existing seed is deliberately not run by this script. Do not run `npm run db:seed` afterwards unless you explicitly want to restore the demo catalogue and demo collections. The seed also upserts test users and password hashes, so it is not part of this reset workflow.

## Before execution

1. Confirm that your backend is configured to use the intended **development Neon project/branch**.
2. Create a Neon restore point or branch/backup before deleting anything.
3. From `backend`, run the dry-run first:

   ```powershell
   npm run db:reset-catalogue-data
   ```

   This only prints the target host/database and row counts. It does not modify data.
4. Check the target host, database name and counts carefully. Do not proceed if the target is not the intended development database.

## Execute

In the same PowerShell session, set the exact host and database name printed by the dry-run (do not include credentials):

```powershell
$env:CARD_RESET_DATABASE_HOST = "your-neon-hostname"
$env:CARD_RESET_DATABASE_NAME = "your-database-name"
$env:CARD_RESET_CONFIRMATION = "DELETE_CATALOGUE_COLLECTIONS_WISHLISTS"

npm run db:reset-catalogue-data -- --execute
```

The script requires all three safety values to match. It deletes dependent records in foreign-key-safe order, inside a transaction, and verifies that catalogue/collection/wishlist tables are empty while user and password-reset-token counts remain unchanged.

After successful execution, unset the temporary confirmation variables:

```powershell
Remove-Item Env:CARD_RESET_DATABASE_HOST
Remove-Item Env:CARD_RESET_DATABASE_NAME
Remove-Item Env:CARD_RESET_CONFIRMATION
```

## Important

- This is a destructive operation and is not reversible without restoring the database backup.
- Never run it against production or a database containing real collector data.
- Do not use `prisma migrate reset`: that resets the database schema/data and is outside the scope of this operation.
- Do not use the normal demo seed as a substitute for this utility.
