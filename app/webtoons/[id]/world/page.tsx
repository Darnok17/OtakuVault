import { TitleWorldDetail, titleWorldMetadata } from "@/app/_components/TitleDetail";

export function generateMetadata({ params }: PageProps<"/webtoons/[id]/world">) {
  return titleWorldMetadata("webtoon", params);
}

export default function WebtoonWorldPage({ params }: PageProps<"/webtoons/[id]/world">) {
  return <TitleWorldDetail type="webtoon" params={params} />;
}
