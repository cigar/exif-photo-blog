'use client';

import { useState } from 'react';
import AdminAlbumForm from '@/admin/AdminAlbumForm';
import { PATH_ADMIN_ALBUMS } from '@/app/path';
import AdminPage from '@/admin/AdminPage';
import { Albums } from '@/album';
import { Tags } from '@/tag';

export default function AdminAlbumCreateClient({
  hasLocationServices,
  topLevelAlbums = [],
  mentionAlbums = [],
  mentionTags = [],
  defaultParentAlbumId,
  defaultSourceTag,
}: {
  hasLocationServices?: boolean
  topLevelAlbums?: import('@/album').Album[]
  mentionAlbums?: Albums
  mentionTags?: Tags
  defaultParentAlbumId?: string
  defaultSourceTag?: string
}) {
  const [title, setTitle] = useState('');

  return (
    <AdminPage
      backPath={PATH_ADMIN_ALBUMS}
      backLabel="Albums"
      breadcrumb={title.trim() ? title : 'Create Album'}
      breadcrumbEllipsis
    >
      <AdminAlbumForm
        album={{
          id: '',
          title: '',
          slug: '',
          parentAlbumId: defaultParentAlbumId,
          sourceTag: defaultSourceTag,
        }}
        hasLocationServices={hasLocationServices}
        mode="create"
        topLevelAlbums={topLevelAlbums}
        mentionAlbums={mentionAlbums}
        mentionTags={mentionTags}
        onTitleChange={setTitle}
      />
    </AdminPage>
  );
}
