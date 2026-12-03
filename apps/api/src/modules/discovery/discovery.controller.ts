import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  eventListQuerySchema,
  searchQuerySchema,
  showsByDateQuerySchema,
  venueListQuerySchema,
  type EventListQuery,
  type SearchQuery,
  type ShowsByDateQuery,
  type VenueListQuery,
} from '@theatre-buddy/contracts';
import { Public } from '../../platform/auth/decorators.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { DiscoveryService } from './discovery.service.js';

/** Public, read-only discovery endpoints (docs/04 §4). Theatres are "venues" in the API. */
@Controller()
@Public()
export class DiscoveryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get('cities')
  cities() {
    return this.discovery.listCities();
  }

  @Get('venues')
  venues(@Query(new ZodValidationPipe(venueListQuerySchema)) query: VenueListQuery) {
    return this.discovery.listVenues(query);
  }

  @Get('venues/:idOrSlug')
  venue(@Param('idOrSlug') idOrSlug: string) {
    return this.discovery.getVenue(idOrSlug);
  }

  @Get('venues/:idOrSlug/shows')
  venueShows(
    @Param('idOrSlug') idOrSlug: string,
    @Query(new ZodValidationPipe(showsByDateQuerySchema)) query: ShowsByDateQuery,
  ) {
    return this.discovery.getVenueShows(idOrSlug, query);
  }

  @Get('events')
  events(@Query(new ZodValidationPipe(eventListQuerySchema)) query: EventListQuery) {
    return this.discovery.listEvents(query);
  }

  @Get('events/:idOrSlug')
  event(@Param('idOrSlug') idOrSlug: string) {
    return this.discovery.getEvent(idOrSlug);
  }

  @Get('events/:idOrSlug/shows')
  eventShows(
    @Param('idOrSlug') idOrSlug: string,
    @Query(new ZodValidationPipe(showsByDateQuerySchema)) query: ShowsByDateQuery,
  ) {
    return this.discovery.getEventShows(idOrSlug, query);
  }

  @Get('shows/:showId')
  show(@Param('showId') showId: string) {
    return this.discovery.getShow(showId);
  }

  @Get('search')
  search(@Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQuery) {
    return this.discovery.search(query);
  }
}
