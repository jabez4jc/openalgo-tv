import { Redirect } from 'expo-router'

// Task 7 routes by session; until then the first run starts at the server address.
export default function Index() {
  return <Redirect href="/server" />
}
