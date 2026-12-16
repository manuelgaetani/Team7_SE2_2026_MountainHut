import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type {
  PredefinedHike,
  RegisterHikeData,
  RegisteredHike,
  UpdateHikePartyData,
} from '@mountain-hut/shared';
import { registerHikeSchema, updateHikePartySchema } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { Roles } from '../../auth/presentation/roles.decorator.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { ApiZodBody } from '../../presentation/api-zod-body.decorator.js';
import { CurrentUser } from '../../presentation/current-user.decorator.js';
import type { AuthenticatedUser } from '../../presentation/current-user.decorator.js';
import { ZodValidationPipe } from '../../presentation/zod-validation.pipe.js';
import { CompleteHike } from '../application/complete-hike.js';
import { ListMyHikes } from '../application/list-my-hikes.js';
import { CheckInHike } from '../application/check-in-hike.js';
import { ListPredefinedHikes } from '../application/list-predefined-hikes.js';
import { RegisterHike } from '../application/register-hike.js';
import { UpdateHikeParty } from '../application/update-hike-party.js';

// MH-20: hikers register their planned hikes. MH-22: they mark them as safely completed. MH-23:
// they change the party until the departure.
@ApiTags('hikes')
@ApiCookieAuth()
@Controller('hikes')
@UseGuards(AuthGuard, RolesGuard)
@Roles('HIKER')
export class HikesController {
  constructor(
    private readonly registerHike: RegisterHike,
    private readonly predefinedHikes: ListPredefinedHikes,
    private readonly myHikes: ListMyHikes,
    private readonly checkIn: CheckInHike,
    private readonly completeHike: CompleteHike,
    private readonly updateParty: UpdateHikeParty,
  ) {}

  // The hut's list of hikes, to fill the registration from one of them.
  @Get('predefined')
  listPredefined(): Promise<PredefinedHike[]> {
    return this.predefinedHikes.execute();
  }

  // The hikes of the logged-in hiker, for the personal area.
  @Get('mine')
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<RegisteredHike[]> {
    return this.myHikes.execute(user.id);
  }

  @Post()
  @HttpCode(201)
  @ApiZodBody(registerHikeSchema)
  register(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerHikeSchema)) body: RegisterHikeData,
  ): Promise<RegisteredHike> {
    return this.registerHike.execute(user.id, body, new Date());
  }

  // MH-21: a hiker checks in their own hike, the staff any hike (overrides the class roles).
  @Post(':id/check-in')
  @HttpCode(200)
  @Roles('HIKER', 'EMPLOYEE', 'WARDEN')
  checkInHike(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<RegisteredHike> {
    return this.checkIn.execute(user.id, user.role, id, new Date());
  }

  // MH-22: the hiker is back safely, or (before the departure) will not leave: the hike is closed.
  @Post(':id/complete')
  @HttpCode(200)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<RegisteredHike> {
    return this.completeHike.execute(user.id, id, new Date());
  }

  // MH-23: the hiker gives or changes the party until the departure; the body replaces it.
  @Put(':id/party')
  @HttpCode(200)
  @ApiZodBody(updateHikePartySchema)
  replaceParty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(updateHikePartySchema)) body: UpdateHikePartyData,
  ): Promise<RegisteredHike> {
    return this.updateParty.execute(user.id, id, body, new Date());
  }
}
