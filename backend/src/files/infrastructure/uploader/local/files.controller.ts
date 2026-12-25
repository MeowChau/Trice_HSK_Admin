import { ActiveGuard } from '../../../../auth/guards/active.guard';
import {
  Controller,
  Get,
  Param,
  Post,
  Response,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'; 
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'; 
import { BadRequestException, ServiceUnavailableException, } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExcludeEndpoint,
  ApiTags,
} from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { FilesLocalService } from './files.service';
import { FileResponseDto } from './dto/file-response.dto';
import type { Response as ExpressResponse } from 'express';

@ApiTags('Files')
@Controller({
  path: 'files',
  version: '1',
})
export class FilesLocalController {
  private readonly r2 =
    process.env.R2_ENDPOINT &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET
      ? new S3Client({
          region: 'auto',
          endpoint: process.env.R2_ENDPOINT,
          credentials: {
            accessKeyId: process.env.R2_ACCESS_KEY_ID,
            secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          },
        })
      : null;

  constructor(private readonly filesService: FilesLocalService) {}

  @ApiCreatedResponse({
    type: FileResponseDto,
  })
  @ApiBearerAuth()
  @UseGuards(AuthGuard('jwt'), ActiveGuard)
  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<FileResponseDto> {
    return this.filesService.create(file);
  }

 @Get(':path') 
  @ApiExcludeEndpoint() 
  async download( 
      @Param('path') path: string, 
      @Response() response: ExpressResponse, 
  ) { 
    if ( 
      !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(webp|jpg|jpeg|png|mp3|wav|ogg|m4a)$/i.test( 
        path,
      )
    ) { 
      throw new BadRequestException('Invalid file name');
    } 
    
    // Phục vụ file từ Cloudflare R2 
    if (this.r2) { 
      const command = new GetObjectCommand({ 
        Bucket: process.env.R2_BUCKET, 
        Key: `files/${path}`,
      }); 
      
      const signedUrl = await getSignedUrl(this.r2, command, { 
        expiresIn: 3600,
      }); 
      
      response.setHeader('Cache-Control', 'private, no-store');
      
      return response.redirect(307, signedUrl); 
    }
    
    if (process.env.VERCEL) { 
      throw new ServiceUnavailableException( 
        'R2 storage is not configured', 
      );
    }
    
    // Giữ nguyên khả năng chạy local 
    return response.sendFile(path, {
      root: './files',
    });
  }
}
