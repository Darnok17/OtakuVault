import { TitleWorldDetail, titleWorldMetadata } from "@/app/_components/TitleDetail";

export function generateMetadata({ params }: PageProps<"/manga/[id]/world">) {
  return titleWorldMetadata("manga", params);
}

export default function MangaWorldPage({ params }: PageProps<"/manga/[id]/world">) {
  return <TitleWorldDetail type="manga" params={params} />;
}
