export const sections = ['transition-01', 'shaft', 'corridor-02'] as const
export type Section = (typeof sections)[number]
