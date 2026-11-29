import { TitleWorldDetail, titleWorldMetadata } from "@/app/_components/TitleDetail";

export function generateMetadata({ params }: PageProps<"/anime/[id]/world">) {
  return titleWorldMetadata("anime", params);
}

export default function AnimeWorldPage({ params }: PageProps<"/anime/[id]/world">) {
  return <TitleWorldDetail type="anime" params={params} />;
}
