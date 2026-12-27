import { Redirect } from 'expo-router';
/** An address the app doesn't know (an old link, a page only the website has) opens Home. */
export default function NotFound() { return <Redirect href="/" />; }
