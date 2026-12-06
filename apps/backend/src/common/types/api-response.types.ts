export interface ApiResponseMeta {
  requestId: string;
}

export interface ApiSuccessResponse<T> {
  data: T;
  meta: ApiResponseMeta;
}

export interface ApiPage {
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ApiPaginatedResponse<T> {
  data: readonly T[];
  page: ApiPage;
  meta: ApiResponseMeta;
}

export interface ApiErrorDetail {
  field?: string;
  code?: string;
  message: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details: readonly ApiErrorDetail[];
  };
  meta: ApiResponseMeta;
}

export class PaginatedResult<T> {
  constructor(
    readonly data: readonly T[],
    readonly page: ApiPage,
  ) {}
}

export class ApiResponseEnvelope<T> {
  constructor(
    readonly data: T,
    readonly meta: ApiResponseMeta,
  ) {}
}
