/**
 * A RingCX category, which an agent can tag a call with when they submit its
 * disposition.
 */
export interface CxCategory {
  id: string;
  name: string;
  groupId?: string;
  code?: string | null;
  /** RingCX tag color; null to use the group's. */
  color?: string | null;
}

/**
 * A RingCX category group, as `/omni/config/v1/.../category-groups/with-children`
 * answers it.
 */
export interface CxCategoryGroup {
  id: string;
  name: string;
  /** The agent must pick at least one category of the group. */
  mandatory: boolean;
  /** The agent can pick more than one category of the group. */
  multiple: boolean;
  /** RingCX tag color, such as `RED`. */
  color?: string;
  type?: string;
  active?: boolean;
  categories: CxCategory[];
}

/**
 * The category groups request's outcome. Returned rather than thrown, since an
 * error thrown from a delegated call does not reach a caller on another port.
 */
export interface CxCategoryGroupsResult {
  /** HTTP status; 0 when the request was not sent or did not complete. */
  status: number;
  groups: CxCategoryGroup[];
}
