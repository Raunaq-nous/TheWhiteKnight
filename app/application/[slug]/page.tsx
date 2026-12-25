import SlugRedirect from "./redirect";

// Old links of the form /application/<job> open the job's page. Nobody's job names are built in.
export default async function ApplicationSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <SlugRedirect slug={slug} />;
}
