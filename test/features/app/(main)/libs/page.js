import Link from 'next/link';
import { Suspense } from 'react';
import { Fold, FoldPanel, Kids, List, Render } from './libs';
import { Tag } from './tag';

async function Slow() {
  await new Promise((done) => setTimeout(done, 300));
  return <Render render={<Tag id="late"><i>x</i></Tag>}>Late link</Render>;
}

// next-intl's Link is one of these on the server. What it draws reaches the button wrapped.
async function ServerLink(props) {
  await new Promise((done) => setTimeout(done, 20));
  return <Link {...props} />;
}

// What libraries do with React that a site rarely does itself.
export default function Page() {
  return (
    <>
      <h1>Libraries</h1>
      <div id="handed">
      <Render render={<ServerLink id="passed" href="/a" />}>Passed link</Render>
      <Suspense fallback="waiting"><Slow /></Suspense>
      </div>
      <Link id="to-moved" href="/moved">Moved</Link>
      <Link id="to-drawn" href="/slow">Drawn on request</Link>
      <Link prefetch={true} href="/search?q=whole">Fetched whole</Link>
      <List />
      <Fold><FoldPanel /></Fold>
      <Kids />
    </>
  );
}
