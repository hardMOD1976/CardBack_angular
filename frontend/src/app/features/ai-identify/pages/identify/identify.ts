
import {
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Spinner } from '../../../../shared/ui/spinner/spinner';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import {
  AiIdentifyService,
  CatalogueMatchResult,
  FigureIdentificationMatch,
} from '../../services/ai-identify.service';

@Component({
  selector: 'app-identify',
  standalone: true,
  imports: [CommonModule, RouterLink, Spinner],
  templateUrl: './identify.html',
  styleUrl: './identify.scss',
})
export class Identify implements OnDestroy {
  private readonly service = inject(AiIdentifyService);
  private readonly destroyRef = inject(DestroyRef);

  private cameraVideoElement?: HTMLVideoElement;
  private cameraStream: MediaStream | null = null;
  private cameraRequestId = 0;
  private fileReader: FileReader | null = null;
  private destroyed = false;

  @ViewChild('cameraVideo')
  set cameraVideoQuery(
    element: ElementRef<HTMLVideoElement> | undefined,
  ) {
    this.cameraVideoElement = element?.nativeElement;
    this.attachCameraStream();
  }

  @ViewChild('fileInput')
  private fileInput!: ElementRef<HTMLInputElement>;

  readonly file = signal<File | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly matches = signal<FigureIdentificationMatch[]>([]);
  readonly catalogueResults = signal<CatalogueMatchResult[]>([]);
  readonly matching = signal(false);
  readonly matchingError = signal('');

  readonly disclaimer = signal('');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly cameraError = signal('');
  readonly cameraActive = signal(false);
  readonly cameraStarting = signal(false);
  readonly capturing = signal(false);

  readonly maxImageBytes = 5 * 1024 * 1024;

  selectFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const selectedFile = input.files?.[0];

    // Permet tornar a seleccionar el mateix fitxer.
    input.value = '';

    if (!selectedFile || this.loading()) {
      return;
    }

    this.stopCamera();
    this.setSelectedFile(selectedFile);
  }

  private setSelectedFile(file: File): void {
    this.error.set('');
    this.cameraError.set('');
    this.matches.set([]);
    this.catalogueResults.set([]);
    this.matchingError.set('');
    this.disclaimer.set('');

    // No mantenim una imatge anterior si la nova selecció és invàlida.
    this.releasePreview();
    this.file.set(null);

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.error.set('Choose a JPG, PNG or WebP image.');
      return;
    }

    if (file.size > this.maxImageBytes) {
      this.error.set('Choose an image smaller than 5 MB.');
      return;
    }

    this.file.set(file);
    this.previewUrl.set(URL.createObjectURL(file));
  }

  openFilePicker(): void {
    if (this.loading()) {
      return;
    }

    // Si hi ha una petició de càmera pendent, la cancel·lem.
    this.stopCamera();
    this.cameraError.set('');

    this.fileInput.nativeElement.click();
  }

  async openCamera(): Promise<void> {
    if (
      this.loading() ||
      this.cameraStarting() ||
      this.cameraActive()
    ) {
      return;
    }

    this.stopCamera();

    this.cameraError.set('');
    this.error.set('');

    if (!navigator.mediaDevices?.getUserMedia) {
      this.cameraError.set(
        'Camera access is not supported by this browser. You can upload an image instead.',
      );
      return;
    }

    const requestId = ++this.cameraRequestId;

    this.cameraStarting.set(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
        },
      });

      // La petició pot haver estat cancel·lada mentre esperàvem permisos.
      if (this.destroyed || requestId !== this.cameraRequestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.cameraStream = stream;
      this.cameraActive.set(true);

      // El vídeo s'associarà al stream quan Angular el renderitzi.
      // Ho gestiona el setter de @ViewChild.
    } catch (failure) {
      if (this.destroyed || requestId !== this.cameraRequestId) {
        return;
      }

      if (failure instanceof DOMException) {
        if (
          failure.name === 'NotAllowedError' ||
          failure.name === 'PermissionDeniedError'
        ) {
          this.cameraError.set(
            'Camera permission was denied. Allow camera access in your browser settings or upload an image instead.',
          );
          return;
        }

        if (
          failure.name === 'NotFoundError' ||
          failure.name === 'DevicesNotFoundError'
        ) {
          this.cameraError.set(
            'No camera was found on this device. You can upload an image instead.',
          );
          return;
        }
      }

      this.cameraError.set(
        'The camera could not be started. You can upload an image instead.',
      );
    } finally {
      if (requestId === this.cameraRequestId) {
        this.cameraStarting.set(false);
      }
    }
  }

  private attachCameraStream(): void {
    const video = this.cameraVideoElement;
    const stream = this.cameraStream;

    if (!video || !stream || !this.cameraActive()) {
      return;
    }

    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }

    void video.play().catch(() => {
      // Ignorem errors d'un stream que ja no és l'actual.
      if (this.destroyed || this.cameraStream !== stream) {
        return;
      }

      this.cameraError.set(
        'The camera preview could not be started. You can upload an image instead.',
      );

      this.stopCamera();
    });
  }

  closeCamera(): void {
    this.stopCamera();
    this.cameraError.set('');
  }

  async capturePhoto(): Promise<void> {
    if (
      this.loading() ||
      this.capturing() ||
      !this.cameraActive()
    ) {
      return;
    }

    const stream = this.cameraStream;
    const video = this.cameraVideoElement;

    if (!stream || !video) {
      this.cameraError.set(
        'The camera is not ready yet. Please try again.',
      );
      return;
    }

    if (!video.videoWidth || !video.videoHeight) {
      this.cameraError.set(
        'The camera is not ready yet. Please try again.',
      );
      return;
    }

    this.capturing.set(true);
    this.cameraError.set('');

    try {
      const canvas = document.createElement('canvas');

      // Limitem la resolució per evitar imatges innecessàriament grans.
      const maxDimension = 1920;
      const scale = Math.min(
        1,
        maxDimension / Math.max(video.videoWidth, video.videoHeight),
      );

      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);

      const context = canvas.getContext('2d');

      if (!context) {
        this.cameraError.set(
          'The photo could not be captured. Please try again.',
        );
        return;
      }

      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.88);
      });

      // Si la càmera s'ha tancat durant la captura, descartem la imatge.
      if (
        this.destroyed ||
        !this.cameraActive() ||
        this.cameraStream !== stream
      ) {
        return;
      }

      if (!blob) {
        this.cameraError.set(
          'The photo could not be captured. Please try again.',
        );
        return;
      }

      const photo = new File(
        [blob],
        `cardback-capture-${Date.now()}.jpg`,
        { type: 'image/jpeg' },
      );

      if (photo.size > this.maxImageBytes) {
        this.cameraError.set(
          'The captured image is larger than 5 MB. Please try again.',
        );
        return;
      }

      this.stopCamera();
      this.setSelectedFile(photo);
    } catch {
      this.cameraError.set(
        'The photo could not be captured. Please try again.',
      );
    } finally {
      this.capturing.set(false);
    }
  }

  identify(): void {
    const selectedFile = this.file();

    if (!selectedFile || this.loading()) {
      return;
    }

    this.loading.set(true);
    this.error.set('');
    this.matches.set([]);
    this.catalogueResults.set([]);
    this.matchingError.set('');
    this.disclaimer.set('');

    const reader = new FileReader();
    this.fileReader = reader;

    reader.onerror = () => {
      if (this.destroyed || this.fileReader !== reader) {
        return;
      }

      this.fileReader = null;
      this.loading.set(false);
      this.error.set(
        'The image could not be read. Please choose it again.',
      );
    };

    reader.onabort = () => {
      if (this.fileReader === reader) {
        this.fileReader = null;
        this.loading.set(false);
      }
    };

    reader.onload = () => {
      if (this.destroyed || this.fileReader !== reader) {
        return;
      }

      this.fileReader = null;

      const dataUrl = String(reader.result || '');
      const imageBase64 = dataUrl.split(',')[1];

      if (!imageBase64) {
        this.loading.set(false);
        this.error.set(
          'The image could not be read. Please choose it again.',
        );
        return;
      }

      this.service
        .identify(imageBase64, selectedFile.type)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (result) => {
            this.matches.set(
              Array.isArray(result.matches)
                ? result.matches.slice(0, 5)
                : [],
            );

            this.disclaimer.set(
              result.disclaimer ||
                'AI suggestions are not verified catalogue records.',
            );

            if (!result.matches?.length) {
              this.loading.set(false);
              return;
            }

            this.matching.set(true);
            this.service
              .matchCatalogue(result.matches.slice(0, 5))
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe({
                next: (catalogueResult) => {
                  this.catalogueResults.set(catalogueResult.results ?? []);
                  this.matching.set(false);
                  this.loading.set(false);
                },
                error: (failure: HttpErrorResponse) => {
                  this.matchingError.set(
                    failure.error?.message ||
                      'The Cardback catalogue could not be checked.',
                  );
                  this.matching.set(false);
                  this.loading.set(false);
                },
              });
          },
          error: (failure: HttpErrorResponse) => {
            this.error.set(
              failure.error?.message ||
                'Could not identify the figure. Please try again.',
            );

            this.loading.set(false);
          },
        });
    };

    reader.readAsDataURL(selectedFile);
  }

  clear(): void {
    if (this.loading()) {
      return;
    }

    this.stopCamera();
    this.releasePreview();

    this.file.set(null);
    this.matches.set([]);
    this.catalogueResults.set([]);
    this.matching.set(false);
    this.matchingError.set('');
    this.disclaimer.set('');
    this.error.set('');
    this.cameraError.set('');
  }

  private releasePreview(): void {
    const url = this.previewUrl();

    if (url) {
      URL.revokeObjectURL(url);
    }

    this.previewUrl.set(null);
  }

  private stopCamera(): void {
    // Invalida qualsevol petició getUserMedia pendent.
    this.cameraRequestId++;

    this.cameraStarting.set(false);
    this.cameraActive.set(false);
    this.capturing.set(false);

    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((track) => track.stop());
      this.cameraStream = null;
    }

    if (this.cameraVideoElement) {
      this.cameraVideoElement.pause();
      this.cameraVideoElement.srcObject = null;
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;

    this.stopCamera();

    if (this.fileReader?.readyState === FileReader.LOADING) {
      this.fileReader.abort();
    }

    this.fileReader = null;

    this.releasePreview();
  }
}
