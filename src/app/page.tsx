import { redirect } from 'next/navigation';

// The root is not a public index: client reports live only at /r/<secret-token>.
export default function Home() {
  redirect('/admin');
}
