/** Dedicated page for the isolated player, observed playtest and temporary merge editor. */
export const PROJECT_VERSION_PLAYER_PAGE = 'git-project-preview.html';

/** The host may check a document or a window before loading the preview UI. */
export const isProjectVersionPlayer = (document?: {location?: {pathname: string}} | null): boolean =>
    document?.location?.pathname.split('/').pop() === PROJECT_VERSION_PLAYER_PAGE;
