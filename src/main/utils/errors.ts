export class CaptureError extends Error {
  constructor(
    message: string,
    public readonly platform: string
  ) {
    super(message)
    this.name = 'CaptureError'
  }
}

export class TranscriptionError extends Error {
  constructor(
    message: string,
    public readonly code?: number
  ) {
    super(message)
    this.name = 'TranscriptionError'
  }
}

export class OpenAIError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number
  ) {
    super(message)
    this.name = 'OpenAIError'
  }
}

export class SettingsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SettingsError'
  }
}
