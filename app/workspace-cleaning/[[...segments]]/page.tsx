import type { Metadata } from "next";

import {
  publicCategoryMetadata,
  renderPublicCategoryPage,
} from "@/lib/seo/render-public-category-page";

export const revalidate = 300;

export function generateStaticParams() {
  return [{"segments": []}, {"segments": ["office"]}, {"segments": ["retail-and-hospitality"]}, {"segments": ["education"]}, {"segments": ["communal-areas"]}];
}


type PageProps = {
  params: { segments?: string[] };
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return publicCategoryMetadata("commercial", params.segments ?? []);
}

export default async function WorkspaceCleaningPage({ params }: PageProps) {
  return renderPublicCategoryPage("commercial", params.segments ?? []);
}
