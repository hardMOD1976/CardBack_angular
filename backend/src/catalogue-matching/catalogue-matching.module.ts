import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CatalogueMatchingController } from './catalogue-matching.controller';
import { CatalogueMatchingService } from './catalogue-matching.service';

@Module({
  imports: [PrismaModule],
  controllers: [CatalogueMatchingController],
  providers: [CatalogueMatchingService],
})
export class CatalogueMatchingModule {}
