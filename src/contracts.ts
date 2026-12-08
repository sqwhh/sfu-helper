export type PublicGetOperation = 'rmpHtml' | 'courseDiggersJson' | 'courseDiggersHtml'
  | 'calendarHtml' | 'outlines' | 'coursys';

export type GraphqlOperation = 'AutocompleteSearchQuery' | 'BatchNewSearchTeachersQuery'
  | 'BatchTeacherRatingsPageQuery';

export interface RequestOptions {
  timeout: number;
  bypassCache: boolean;
  priority: 0 | 1;
}

export type PublicRequest = RequestOptions & (
  | { type: 'SFU_PUBLIC_GET'; operation: PublicGetOperation; url: string }
  | { type: 'SFU_RMP_GRAPHQL'; operation: GraphqlOperation; variables: Record<string, string | number | null> }
);

export interface PublicResponse {
  ok: boolean;
  status: number;
  responseText: string;
  error?: string;
  timedOut?: boolean;
  cacheHit?: boolean;
  graphqlError?: boolean;
}

export interface CacheEntry {
  expiresAt: number;
  response: PublicResponse;
}

export interface AcademicAttempt {
  course: string;
  grade?: string;
  credits?: number | null;
  status?: string;
  notes?: string;
  wqb?: string[];
}

export interface AcademicTerm {
  termId: string;
  label: string;
  courses: string[];
  courseRecords: AcademicAttempt[];
}

export interface AcademicSettings {
  takenCourses?: string[];
  takenCoursesStartTerm?: string;
  takenCourseSemesters?: AcademicTerm[];
  takenCourseCreditCatalog?: Record<string, number>;
  earnedCredits?: number;
  studentYearLevel?: number;
}
