import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUserId } from '../auth/decorators/current-user-id.decorator';
import { CatalogueMatchingService } from './catalogue-matching.service';
import { MatchCatalogueDto } from './dto/match-catalogue.dto';

@ApiTags('Catalogue Matching')
@ApiBearerAuth('access-token')
@Controller('catalogue-matching')
export class CatalogueMatchingController {
  constructor(private readonly service: CatalogueMatchingService) {}

  @Post()
  @ApiOperation({
    summary: 'Match AI identification candidates against the active catalogue',
    description: 'Returns real catalogue Product Releases and checks ownership for the authenticated user.',
  })
  @ApiCreatedResponse({ description: 'Catalogue matching completed.' })
  match(
    @CurrentUserId() userId: string,
    @Body() dto: MatchCatalogueDto,
  ) {
    return this.service.match(userId, dto.matches);
  }
}
