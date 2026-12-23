import Link from 'next/link';
export default function Layout({ children }) { return <section><Link id="to-far" href="/deep/far" prefetch={false}>Far</Link>{children}</section>; }
