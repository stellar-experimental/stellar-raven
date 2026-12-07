export interface SkillSection {
  heading: string;
  slug: string;
  startLine: number;
  endLine: number;
}

export function plainText(markdown: string): string;
export function slugify(text: string): string;
export function parseFrontmatter(content: string): {
  attrs: Record<string, string>;
  body: string;
};
export function extractSkillSections(body: string): SkillSection[];
