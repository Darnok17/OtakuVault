import { TitleWorldDetail, titleWorldMetadata } from "@/app/_components/TitleDetail";

export function generateMetadata({ params }: PageProps<"/novels/[id]/world">) {
  return titleWorldMetadata("novel", params);
}

export default function NovelWorldPage({ params }: PageProps<"/novels/[id]/world">) {
  return <TitleWorldDetail type="novel" params={params} />;
}
