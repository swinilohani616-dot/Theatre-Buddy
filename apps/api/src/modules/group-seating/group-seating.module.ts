import { Module } from '@nestjs/common';
import { GroupSeatingController } from './group-seating.controller.js';
import { GroupSeatingService } from './group-seating.service.js';

@Module({ controllers: [GroupSeatingController], providers: [GroupSeatingService] })
export class GroupSeatingModule {}
