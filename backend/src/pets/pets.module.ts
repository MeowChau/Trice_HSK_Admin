import { Global, Module } from '@nestjs/common';
import { PetsController } from './pets.controller';
import { PetsService } from './pets.service';
import { PetLearningService } from './pet-learning.service';

@Global()
@Module({
  controllers: [PetsController],
  providers: [PetsService, PetLearningService],
  exports: [PetsService, PetLearningService],
})
export class PetsModule {}
