import { useEffect } from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMail } from '@/lib/store';

// A shared link like https://tempmail.prahladsingh.in/i/rahul, or dabbamail://i/rahul, opens that inbox.
export default function OpenShared() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { ready, openInbox } = useMail();
  useEffect(() => { if (ready && name) void openInbox(String(name)); }, [ready, name, openInbox]);
  return <Redirect href="/" />;
}
