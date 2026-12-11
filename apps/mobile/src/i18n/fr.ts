/**
 * @file fr.ts
 * @description French UI strings — single source of truth for all user-visible text.
 *   Add keys here first, then mirror them in en.ts. The i18n/index.ts hook
 *   selects the active locale based on settingsStore.language.
 * @author DoodzProg
 * @version 1.7.1
 * @license CC-BY-NC-4.0
 */
// French UI strings — single source of truth for all user-visible text.
// Swap this import for another locale file to add a new language.
export const t = {

  // ─── Common ────────────────────────────────────────────────────────────────
  common: {
    retry: 'Réessayer',
    back: 'Retour',
    loadError: 'Chargement impossible',
    loadErrorMessage: 'Vérifiez votre connexion, puis réessayez.',
    offlineUnavailable: 'Indisponible hors ligne',
    offlineUnavailableMessage: 'Cette page revient dès que vous êtes en ligne.',
  },

  // ─── Design v2 components ──────────────────────────────────────────────────
  ui: {
    seeAll: 'Tout voir',
    clearSearch: 'Effacer la recherche',
    badgeOnline: 'En ligne',
    badgeMagic: 'Magique',
    badgeDownloaded: 'Téléchargé',
    badgeLossless: 'Lossless',
    like: 'Ajouter aux titres likés',
    unlike: 'Retirer des titres likés',
    addToPlaylist: 'Ajouter à une playlist',
    addToQueue: 'À la file',
    addedToQueue: (title: string) => `« ${title} » ajouté à la file d'attente`,
    download: 'Télécharger',
    downloading: 'Téléchargement en cours',
    downloadFailed: 'Échec du téléchargement, touchez pour réessayer',
    nowPlaying: 'En cours de lecture',
    unavailableOffline: 'Indisponible hors ligne',
    open: 'Ouvrir',
    close: 'Fermer',
    play: 'Lecture',
    pause: 'Pause',
    nextTrack: 'Titre suivant',
    previousTrack: 'Titre précédent',
    openPlayer: 'Ouvre le lecteur',
    searchTab: 'Recherche',
    profile: 'Profil',
    accounts: 'Comptes',
    addAccount: 'Ajouter un compte',
    offlineMode: 'Mode hors ligne',
    storage: 'Stockage',
    about: 'À propos',
    website: 'Site de Musonic',
    projectSite: 'Site du projet',
    creatorSite: 'Site du créateur',
    version: 'Version',
  },

  // ─── Server Setup ──────────────────────────────────────────────────────────
  serverSetup: {
    appName: 'Musonic',
    subtitle: 'Connectez votre serveur Subsonic',
    serverNameLabel: 'Nom du serveur',
    serverNamePlaceholder: 'Mon serveur',
    serverUrlLabel: 'URL du serveur',
    serverUrlPlaceholder: 'https://music.exemple.com',
    usernameLabel: 'Identifiant',
    usernamePlaceholder: 'admin',
    passwordLabel: 'Mot de passe',
    connectButton: 'Se connecter',
    savedAccounts: 'Comptes enregistrés',
    successMessage: 'Connecté ! Chargement…',
    missingFieldsTitle: 'Champs manquants',
    missingFieldsBody: 'URL, identifiant et mot de passe requis.',
    errors: {
      wrongCredentials: 'Identifiant ou mot de passe incorrect',
      clientError: (code: number) => `Requête refusée (${code}) — vérifiez l'adresse du serveur`,
      serverError: (code: number) => `Erreur serveur (${code}) — le serveur est en panne`,
      timeout: "Connexion trop lente — délai dépassé",
      unreachable: "Serveur introuvable — vérifiez l'URL",
      notSubsonic: "Aucun serveur Subsonic à cette adresse — vérifiez l'URL",
      generic: 'Connexion impossible',
      revoked: 'Cet appareil a été déconnecté de votre compte. Reconnectez-vous.',
      suspended: "Votre compte a été suspendu. Demandez à l'administrateur du serveur.",
      credentials: 'Votre mot de passe a changé ? Reconnectez-vous avec le nouveau.',
    },
    httpWarning: 'HTTP au lieu de HTTPS — vos identifiants peuvent transiter en clair.',
    httpRefused: 'Adresse en HTTP refusée : utilisez HTTPS, ou une adresse de votre réseau local (ex. http://192.168.1.20:4533).',
  },

  // ─── Tab Bar ───────────────────────────────────────────────────────────────
  tabs: {
    home: 'Accueil',
    search: 'Recherche',
    library: 'Bibliothèque',
    libraryShort: 'Biblio.',
  },

  // ─── Drawer / Navigation ───────────────────────────────────────────────────
  drawer: {
    settings: 'Réglages',
    logout: 'Se déconnecter',
    logoutTitle: 'Se déconnecter',
    logoutMessage: (username: string, host: string) =>
      `Voulez-vous déconnecter ${username} de ${host} ?\n\nVous devrez saisir à nouveau votre mot de passe.`,
    logoutConfirm: 'Déconnecter',
    cancelButton: 'Annuler',
    goOffline: 'Passer hors ligne',
    goOnline: 'Repasser en ligne',
    offlineActive: 'Actif',
    pingFailed: 'Connexion impossible',
    pingFailedMessage: "Impossible de joindre le serveur. Vérifiez votre connexion, ou fermez puis relancez l'application.",
    storageLabel: 'Espace musiques téléchargées',
  },

  // ─── Home ──────────────────────────────────────────────────────────────────
  home: {
    title: 'Accueil',
    likedSongs: 'Titres likés',
    myMusic: 'Ma Musique',
    unknownTitle: 'Titre inconnu',
    unknownArtist: 'Artiste inconnu',
    loadError: "Impossible de charger la page d'accueil",
    offlineEmptyState: 'Contenu non disponible hors ligne',
    offlineSaved: 'Hors ligne : dernier accueil chargé',
    typeSingle: 'Titre',
    typeAlbum: 'Album',
    typePlaylist: 'Playlist',
    typeArtist: 'Artiste',
    /** Card subtitle: the kind, then the artist when known. */
    kindLine: (kind: string, artist?: string) => (artist ? `${kind} · ${artist}` : kind),
    mixSubtitle: (count: number) => `Mix Magique · ${count} titre${count > 1 ? 's' : ''}`,
    playAlbum: (title: string) => `Lire l'album ${title}`,
    playPlaylist: (title: string) => `Lire la playlist ${title}`,
    date: (d: Date) => {
      const days = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
      const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
      return `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]}`;
    },
    filters: {
      all: 'Tout',
      playlists: 'Playlists',
      albums: 'Albums',
      artists: 'Artistes',
    },
    sections: {
      recent: 'Écoutés récemment',
      forYou: 'Pour vous',
      forYouFrom: (names: string) => `D'après ${names}`,
      discover: 'Artistes à découvrir',
      favoriteArtists: 'Vos artistes préférés',
      moreLike: (name: string) => `Plus dans le style de ${name}`,
      likedAlbums: 'Albums de vos titres likés',
      becauseLiked: (title: string) => `Parce que vous avez aimé « ${title} »`,
      magicMixes: 'Mix Magiques',
      magicMixesSubtitle: 'Vos titres et des découvertes, par genre',
      rediscover: 'À redécouvrir',
      newest: 'Nouveautés dans votre bibliothèque',
      random: 'Au hasard',
    },
    playMix: (genre: string) => `Écouter le Mix Magique ${genre}`,
  },

  // ─── Search ────────────────────────────────────────────────────────────────
  connect: {
    button: 'Appareils',
    title: 'Écouter sur',
    thisDevice: 'Ce téléphone',
    playing: 'En lecture',
    playingOn: (name: string) => `Lecture sur ${name}`,
    listenHere: 'Écouter ici',
    alone: 'Joue seul',
    none: 'Aucun autre appareil connecté. Ouvrez Musonic Web ou l’app sur un autre appareil.',
    settings: 'Réglages',
    sync: 'Lecture synchronisée',
    syncOn: 'Vos appareils restent synchronisés : un seul joue à la fois, et la musique vous suit d’un appareil à l’autre. Lancer la lecture sur l’un met les autres en pause.',
    syncOff: 'Chaque appareil joue de son côté, sans mettre les autres en pause.',
    adminNotice: 'Comme pour tout compte sur ce serveur, la personne qui le gère voit le titre en cours et l’appareil utilisé, pour vous aider en cas de problème.',
  },
  podcasts: {
    shows: 'Podcasts',
    foundEpisodes: 'Épisodes où cette personne intervient',
    follow: 'S’abonner',
    following: 'Abonné',
    episodes: 'Épisodes',
    noEpisodes: 'Aucun épisode pour l’instant.',
    none: 'Aucun abonnement. Cherchez une émission dans Rechercher.',
    played: 'Écouté',
    left: (minutes: number) => `Reste ${minutes} min`,
    minutes: (minutes: number) => `${minutes} min`,
    episodesCount: (n: number) => (n === 1 ? '1 épisode' : `${n} épisodes`),
    loadError: 'L’émission n’a pas pu être lue.',
    followError: 'L’abonnement n’a pas abouti.',
    speed: 'Vitesse de lecture',
    back15: 'Reculer de 15 secondes',
    forward30: 'Avancer de 30 secondes',
  },
  search: {
    headerTitle: 'Rechercher',
    placeholder: 'Que souhaitez-vous écouter ?',
    browseAll: 'Parcourir tout',
    trackType: 'Titre',
    artistType: 'Artiste',
    albumType: 'Album',
    noResults: (q: string) => `Aucun résultat pour « ${q} »`,
    noResultsHint: 'Vérifiez l’orthographe, essayez moins de mots ou l’onglet En ligne.',
    browse: 'Parcourir',
    bestResult: 'Meilleur résultat',
    scope: {all: 'Tout', library: 'Ma bibliothèque', online: 'En ligne', podcasts: 'Podcasts'},
    sections: {
      songs: 'Titres',
      artists: 'Artistes',
      albums: 'Albums',
    },
    history: {
      title: 'Recherches récentes',
      clear: 'Effacer',
    },
    offlineEmptyState: 'Recherche non disponible hors ligne',
    discover: {
      empty: 'Likez des titres pour obtenir des recommandations',
      albumsBasedOnLikes: 'Albums basés sur vos titres likés',
      tracksBasedOnLikes: 'Titres basés sur vos titres likés',
      basedOnRecent: 'Selon vos dernières écoutes',
      sameStyle: (artist: string) => `Dans le même style que ${artist}`,
    },
  },

  // ─── Library ───────────────────────────────────────────────────────────────
  library: {
    title: 'Bibliothèque',
    sortTitle: 'Trier par',
    emptyState: 'Aucun élément',
    loadError: 'Impossible de charger la bibliothèque',
    offlineEmptyState: 'Aucun contenu téléchargé',
    offlineDownloadTitle: 'Télécharger la playlist ?',
    offlineDownloadMessage: (name: string, n: number) =>
      `Télécharger « ${name} » pour l'écouter hors ligne ? (${n} titre${n !== 1 ? 's' : ''})`,
    offlineDownloadComplete: (name: string) => `« ${name} » disponible hors ligne`,
    likedTrackCount: (n: number) =>
      `${n} titre${n !== 1 ? 's' : ''} aimé${n !== 1 ? 's' : ''}`,
    createPlaylistTitle: 'Nouvelle playlist',
    searchLibrary: 'Rechercher dans la bibliothèque',
    searchCancel: 'Annuler',
    searchNoResult: 'Aucun résultat',
    createPlaylistPlaceholder: 'Nom de la playlist',
    createPlaylistCancel: 'Annuler',
    createPlaylistConfirm: 'Créer',
    createPlaylistError: 'Impossible de créer la playlist',
    tabs: {playlists: 'Playlists', albums: 'Albums', artists: 'Artistes', podcasts: 'Podcasts', downloads: 'Téléchargés'},
    itemCount: (n: number) => `${n} élément${n !== 1 ? 's' : ''}`,
    downloadedCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''} téléchargé${n !== 1 ? 's' : ''}`,
    showGrid: 'Afficher en grille',
    showList: 'Afficher en liste',
    staleNote: 'Hors connexion : dernière version enregistrée',
    empty: {
      playlists: {title: 'Aucune playlist', message: 'Créez une playlist pour y ranger vos titres.'},
      albums: {title: 'Aucun album', message: 'Les albums que vous ajoutez à votre bibliothèque apparaissent ici.'},
      artists: {title: 'Aucun artiste', message: 'Les artistes de vos albums et titres likés apparaissent ici.'},
      podcasts: {title: 'Aucun podcast', message: 'Abonnez-vous à une émission depuis Rechercher, onglet Podcasts.'},
      downloads: {title: 'Aucun téléchargement', message: 'Téléchargez une playlist pour l’écouter hors ligne.'},
      offline: {title: 'Indisponible hors ligne', message: 'Les albums et artistes reviennent dès que vous êtes en ligne.'},
    },
    pin: 'Épingler',
    unpin: 'Désépingler',
    pinnedToast: 'Épinglé en haut de la bibliothèque',
    unpinnedToast: 'Désépinglé',
    removeFromLibrary: 'Retirer de la bibliothèque',
    removedToast: 'Retiré de la bibliothèque',
    removeError: 'Impossible de retirer cet élément',
    sort: {
      recent: 'Récents',
      added: 'Ajoutés récemment',
      alpha: 'Alphabétique',
      custom: 'Personnalisé',
    },
  },

  // ─── Liked Songs ───────────────────────────────────────────────────────────
  likedSongs: {
    title: 'Titres likés',
    emptyState: "Aucun titre liké pour l'instant",
    trackCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''}`,
    recommendedButton: 'Titres recommandés',
    searchPlaceholder: 'Rechercher dans les titres likés',
    recoTitle: 'Recommandations pour vous',
    recoSubtitle: 'Des titres proches de ceux que vous aimez',
    downloadAll: 'Tout télécharger',
    allDownloaded: 'Tous les titres likés sont téléchargés',
    downloadAllMessage: (n: number) => `Télécharger ${n} titre${n !== 1 ? 's' : ''} liké${n !== 1 ? 's' : ''} pour les écouter hors ligne ?`,
  },

  // ─── Liked Recommendations ─────────────────────────────────────────────────
  likedRecommendations: {
    title: 'Recommandé pour vous',
    subtitle: 'Basé sur vos titres likés',
    loading: 'Recherche de recommandations…',
    emptyState: 'Aucune recommandation disponible pour le moment',
    eyebrow: 'D’après vos titres likés',
    heading: 'Pour vous',
    intro: (n: number, artists: string[]) => {
      const names = artists.length > 1 ? `${artists.slice(0, -1).join(', ')} et ${artists[artists.length - 1]}` : artists[0] ?? '';
      return `${n} titre${n !== 1 ? 's' : ''} proche${n !== 1 ? 's' : ''} de ${names}.`;
    },
    playAll: 'Tout écouter',
    refresh: 'Nouvelles suggestions',
  },

  // ─── Ma Musique (bibliothèque complète) ────────────────────────────────────
  allSongs: {
    title: 'Ma Musique',
    tileSubtitle: 'Toute votre bibliothèque',
    trackCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''}`,
    searchPlaceholder: 'Rechercher dans ma musique',
    searchEmpty: 'Aucun titre trouvé',
    loadingLibrary: 'Chargement de toute votre bibliothèque…',
    sort: {az: 'Titre (A-Z)', artist: 'Artiste', recent: 'Ajoutés récemment'},
    jumpTitle: 'Aller à la lettre',
    jumpHint: 'Touchez une lettre pour y aller',
  },

  // ─── Playlist import (ADR-029) ─────────────────────────────────────────────
  playlistImport: {
    entry: 'Importer une playlist',
    entryDesc: 'Retrouvez une playlist Spotify, Deezer, YouTube Music…',
    title: 'Importer une playlist',
    placeholder: 'Lien de la playlist',
    hint: 'Collez le lien de partage d’une playlist publique. Musonic la recrée avec vos titres et le catalogue en ligne.',
    confirm: 'Importer',
    started: 'Import lancé : la playlist apparaîtra dans la Bibliothèque.',
    banner: (done: number, total: number) => `Import playlist : ${done}/${total}`,
    bannerLabel: (name: string, done: number, total: number) => `Import de la playlist ${name} : ${done} sur ${total}`,
    done: (name: string) => `Playlist importée : ${name}`,
    failed: (name: string) => `L’import de ${name} a échoué.`,
    errors: {
      notPlaylist: 'Ce n’est pas un lien de playlist Spotify, Deezer ou YouTube Music.',
      notFound: 'Playlist introuvable ou privée : elle doit être publique.',
      busy: 'Trop d’imports en attente : patientez qu’ils se terminent.',
      spotify: 'Spotify n’est pas disponible sur ce serveur.',
      unavailable: 'Le service ne répond pas. Réessayez dans un instant.',
      youtubeAlbum: 'Les albums YouTube Music ne peuvent pas être importés : importez une playlist.',
      youtubeLiked: 'Les titres likés et « À regarder plus tard » sont privés : copiez-les d’abord dans une playlist publique.',
      youtubeMix: 'Les mix et radios YouTube changent à chaque écoute : enregistrez d’abord les titres dans une playlist.',
      youtubeKey: 'L’import YouTube n’est pas encore activé : l’administrateur doit ajouter une clé dans la console.',
      youtubeNotPlaylist: 'Ce lien YouTube n’est pas une playlist : partagez la playlist elle-même.',
    },
  },

  // ─── Playlist Detail ───────────────────────────────────────────────────────
  playlistDetail: {
    trackCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''}`,
    contextLabel: 'LECTURE DEPUIS UNE PLAYLIST',
    /** Header of the full player, by the kind of list playing. */
    contextBySource: {
      playlist: 'LECTURE DEPUIS UNE PLAYLIST',
      album: 'LECTURE DEPUIS UN ALBUM',
      artist: 'LECTURE DEPUIS UN ARTISTE',
      liked: 'LECTURE DEPUIS LES TITRES LIKÉS',
      library: 'LECTURE DEPUIS MA MUSIQUE',
      search: 'LECTURE DEPUIS LA RECHERCHE',
      recommendations: 'LECTURE DE RECOMMANDATIONS',
      mix: 'LECTURE D’UN MIX',
      other: 'EN LECTURE',
    } as Record<string, string>,
    byOwner: (owner: string) => `Par ${owner}`,
    options: 'Options de la playlist',
    edit: 'Modifier la playlist',
    editTitle: 'Modifier',
    editHint: 'Faites glisser la poignée pour réordonner. Le rond rouge retire le titre de la playlist.',
    cancel: 'Annuler',
    searchInPlaylist: 'Rechercher dans la playlist',
    searchEmpty: 'Aucun titre trouvé',
    empty: {title: 'Playlist vide', message: 'Ajoutez des titres avec + depuis un album, une recherche ou les recommandations.'},
    loadError: 'Impossible de charger la playlist',
    addReco: (title: string) => `Ajouter ${title} à la playlist`,
    searchPlaceholder: 'Rechercher sur cette page',
    comingSoon: 'Bientôt disponible',
    noDownloadedSongs: 'Aucun titre téléchargé dans cette playlist',
    offlineRecoLabel: 'Suggestions basées sur vos téléchargements',
    editHeader: 'Modifier la playlist',
    saveButton: 'Sauvegarder',
    savedToast: 'Playlist mise à jour',
    saveError: 'Erreur lors de la sauvegarde',
    recommendations: {
      title: 'Titres recommandés',
      subtitle: "D'après les titres de cette playlist",
    },
  },

  // ─── Song Options Sheet ────────────────────────────────────────────────────
  sleepTimer: {
    title: 'Minuteur de veille',
    menu: 'Minuteur de veille',
    menuActive: (left: string) => `Minuteur de veille · ${left}`,
    /** "1 h 05 min", "12 min", "45 s". */
    duration: (seconds: number) => {
      if (seconds < 60) return `${seconds} s`;
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = seconds % 60;
      if (h > 0) return `${h} h${m || s ? ` ${String(m).padStart(2, '0')} min` : ''}${s ? ` ${s} s` : ''}`;
      return `${m} min${s ? ` ${s} s` : ''}`;
    },
    hoursUnit: 'h',
    minutesUnit: 'min',
    secondsUnit: 's',
    start: (d: string) => `Arrêter dans ${d}`,
    pickDuration: 'Choisissez une durée',
    endOfTrack: 'Fin du titre',
    off: 'Désactiver le minuteur',
    stopsIn: (d: string) => `La lecture s'arrête dans ${d}.`,
    stopsAtEnd: "La lecture s'arrête à la fin du titre.",
    shortEnd: 'fin du titre',
  },
  songOptions: {
    startRadio: 'Lancer la radio',
    radioStarting: 'Radio en préparation…',
    radioEmpty: 'Pas assez de titres proches pour une radio',
    radioName: (name: string) => `Radio · ${name}`,
    download: 'Télécharger',
    downloadQueued: 'Téléchargement ajouté',
    downloadRemoved: 'Téléchargement supprimé',
    addToPlaylist: 'Ajouter à la playlist',
    removeFromPlaylist: 'Supprimer de cette playlist',
    addToQueue: "Ajouter à la file d'attente",
    goToAlbum: "Accéder à l'album",
    goToArtist: "Accéder à l'artiste",
    addedToQueue: "Ajouté à la file d'attente",
    removedFromPlaylist: 'Titre supprimé de la playlist',
    addToLiked: 'Ajouter aux titres likés',
    removeFromLiked: 'Retirer des titres likés',
    manageInPlaylists: 'Gérer dans mes playlists',
    addError: "Erreur lors de l'ajout",
    removeError: 'Erreur lors de la suppression',
  },

  // ─── Playlist Options Sheet ────────────────────────────────────────────────
  playlistOptions: {
    addToQueue: "Ajouter à la file d'attente",
    download: 'Télécharger',
    removeDownloads: 'Supprimer les téléchargements',
    pin: 'Épingler la playlist',
    unpin: 'Désépingler la playlist',
    rename: 'Renommer la playlist',
    delete: 'Supprimer la playlist',
    pinnedToast: 'Playlist épinglée',
    unpinnedToast: 'Playlist désépinglée',
    renamedToast: 'Playlist renommée',
    deletedToast: 'Playlist supprimée',
    queuedToast: (n: number) =>
      `${n} titre${n !== 1 ? 's' : ''} ajouté${n !== 1 ? 's' : ''} à la file d'attente`,
    deleteTitle: 'Supprimer la playlist',
    deleteMessage: (name: string) => `Supprimer « ${name} » définitivement ?`,
    deleteConfirm: 'Supprimer',
    cancelButton: 'Annuler',
    byYou: 'par vous',
    trackCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''}`,
    queueError: "Erreur lors de l'ajout à la file d'attente",
    renameError: 'Erreur lors du renommage',
    deleteError: 'Erreur lors de la suppression',
    comingSoon: 'Bientôt disponible',
    editPlaylist: 'Modifier la playlist',
    nameAndInfo: 'Nom et informations',
    editCover: 'Modifier la pochette',
    addAllToPlaylist: 'Ajouter à une playlist',
    addedAllToPlaylist: (n: number, name: string) => `${n} titre${n !== 1 ? 's' : ''} ajouté${n !== 1 ? 's' : ''} dans ${name}`,
    addToPlaylistError: "Erreur lors de l'ajout à la playlist",
  },

  // ─── Rename Modal ──────────────────────────────────────────────────────────
  renameModal: {
    title: 'Renommer la playlist',
    cancelButton: 'Annuler',
    confirmButton: 'Renommer',
  },

  // ─── Playlist Info Modal ──────────────────────────────────────────────────
  playlistInfo: {
    title: 'Nom et informations',
    cancel: 'Annuler',
    save: 'Sauvegarder',
    nameLabel: 'Titre de la playlist',
    namePlaceholder: 'Nom de la playlist',
    descriptionPlaceholder: 'Description (optionnelle)',
    deletePlaylist: 'Supprimer la playlist',
    deleteTitle: 'Supprimer la playlist ?',
    deleteMessage: (name: string) => `Voulez-vous vraiment supprimer « ${name} » ?`,
    deleteConfirm: 'Supprimer',
    deleteCancel: 'Annuler',
    saved: 'Informations sauvegardées',
    saveError: 'Erreur lors de la sauvegarde',
    coverTitle: 'Pochette',
    resetCover: 'Remettre par défaut',
    editCover: 'Modifier la pochette',
    coverChanged: 'Pochette modifiée',
    coverReset: 'Pochette réinitialisée',
  },

  // ─── Add to Playlist Sheet ─────────────────────────────────────────────────
  addToPlaylist: {
    searchPlaceholder: 'Trouver une playlist',
    sortButton: 'Trier',
    newPlaylist: 'Nouvelle playlist',
    savedIn: 'Enregistrée dans',
    addedTo: (title: string, name: string) => { const shortTitle = title.length > 15 ? title.slice(0, 15) + '…' : title; const n = name.length > 15 ? name.slice(0, 15) + '…' : name; return `Titre « ${shortTitle} » ajouté à la playlist « ${n} ».`; },
    removedFrom: (name: string) => `Supprimé de ${name}.`,
    queuedTracks: (n: number) => `${n} titres ajoutés à la file d'attente`,
    queueError: "Erreur lors de l'ajout à la file d'attente",
    trackCount: (n: number) => `${n} titre${n !== 1 ? 's' : ''}`,
    unavailableTrack: 'Titre non disponible localement',
  },

  // ─── Create Playlist Modal ─────────────────────────────────────────────────
  createPlaylist: {
    title: 'Donnez un nom à votre playlist',
    placeholder: 'Ma playlist',
    cancelButton: 'Annuler',
    createButton: 'Créer',
  },

  // ─── Queue Sheet ───────────────────────────────────────────────────────────
  queue: {
    title: "File d'attente",
    close: "Fermer la file d'attente",
    backToPlayer: 'Revenir au lecteur',
    upNext: 'À suivre',
    from: (name: string) => `Depuis ${name}`,
    fallbackName: 'Musique',
    shuffleOn: 'Aléatoire',
    shuffleMagic: 'Aléatoire magique',
    modifyButton: 'Modifier',
    done: 'Terminé',
    select: (title: string) => `Sélectionner ${title}`,
    deselect: (title: string) => `Désélectionner ${title}`,
    reorder: (title: string) => `Déplacer ${title}`,
    play: (title: string, artist: string) => `Lire ${title}, ${artist}`,
    magicSuggestion: 'Suggestion magique',
    empty: 'Rien à suivre',
    playNext: 'Lire ensuite',
    removeCount: (count: number) => `Retirer (${count})`,
    clearAll: 'Tout effacer',
    clearedToast: 'File vidée',
    unreadableToast: 'Titre illisible, passage au suivant',
    playbackFailedToast: 'Lecture impossible. Vérifiez votre connexion.',
    unplayableStopToast: 'Ces titres ne peuvent pas être lus pour le moment. Lecture arrêtée.',
    magicOfflineToast: 'Magique indisponible hors ligne',
    undo: 'Annuler',
    shuffleTile: 'Aléatoire',
    repeatTile: 'Répéter',
    autoplayTile: 'Lecture auto',
    autoplayTitle: 'Lecture automatique',
    autoplaySubtitle: 'Titres similaires après la fin de la file',
  },

  // ─── Like Retry Manager ────────────────────────────────────────────────────
  likes: {
    addedToLiked: 'Ajouté aux titres likés',
    addedToLikedNamed: (title: string) => `« ${title} » ajouté aux titres likés`,
    removedFromLiked: 'Supprimé des titres likés',
    indexError: "Impossible d'ajouter : titre non indexé sur le serveur",
    unavailableTrack: 'Titre non disponible localement',
    sendingToServer: 'Envoi vers votre serveur…',
    stillImporting: 'Import en cours, veuillez patienter…',
    sendError: "Impossible d'importer le titre",
  },

  // ─── Offline Banner ────────────────────────────────────────────────────────
  offline: {
    noInternet: 'Pas de connexion internet',
    serverUnreachable: 'Serveur injoignable',
    offlineModeActive: 'Mode hors ligne',
    goOffline: 'Mode hors ligne',
  },

  // ─── Settings ──────────────────────────────────────────────────────────────
  settings: {
    title: 'Réglages',
    language: {
      sectionTitle: 'Langue',
      system: 'Téléphone',
    },
    scrobbling: {
      note: 'Vos écoutes (la moitié d’un titre, ou 4 minutes) partent vers ces comptes depuis le serveur, même quand l’appli est fermée.',
      connectedAs: (name: string) => `Connecté en tant que ${name}`,
      notConnected: 'Non connecté',
      refused: 'Refusé : reconnectez-vous',
      pending: (n: number) => `${n} écoute${n > 1 ? 's' : ''} en attente`,
      lastfmUnavailable: 'Non configuré sur ce serveur',
      lastfmUnavailableDesc: 'L’administrateur du serveur ajoute une clé Last.fm dans la console.',
      connected: 'Connecté',
      disconnectTitle: (service: string) => `Déconnecter ${service} ?`,
      disconnectMessage: 'Vos écoutes n’y seront plus envoyées. Celles déjà envoyées restent sur votre compte.',
      disconnect: 'Déconnecter',
      cancel: 'Annuler',
      listenbrainzTitle: 'Connecter ListenBrainz',
      token: 'Jeton ListenBrainz',
      tokenHint: 'Il se trouve sur listenbrainz.org → votre profil → Settings → User token.',
      tokenHintServer: (host: string) => `Ce serveur envoie les écoutes à un ListenBrainz auto-hébergé (${host}) : prenez le jeton qu’il vous donne.`,
      tokenRefused: 'ListenBrainz a refusé ce jeton.',
      checking: 'Vérification…',
      connect: 'Connecter',
      failed: 'Cela n’a pas marché. Réessayez.',
    },
    mode: {
      label: 'Réglages avancés',
      desc: 'Affiche aussi les réglages précis : fondu entre les titres, disposition en mode paysage, limite de stockage.',
    },
    account: {
      sectionTitle: 'Compte',
      note: 'Comptes et serveurs se gèrent depuis votre profil.',
    },
    sections: {
      player: 'Lecture',
      downloads: 'Téléchargements',
      display: 'Affichage',
      offline: 'Hors ligne',
      connect: 'Musonic Connect',
      scrobbling: 'Scrobbling',
      quality: 'Qualité et téléchargements',
      appearance: 'Apparence',
    },
    advanced: 'Options avancées',
    player: {
      showRemaining: 'Afficher le temps restant',
      showRemainingDesc: 'Dans le lecteur, le temps qui reste (-1:23) au lieu de la durée totale.',
      progressLabel: 'Style de progression',
      progressDesc:
        "Choisissez comment visualiser l'avancement de la musique dans le lecteur complet.",
      classic: 'Classique',
      waveform: 'Onde sonore',
    },
    transitions: {
      crossfadeLabel: 'Fondu entre les titres',
      crossfadeDesc: 'Fait se chevaucher la fin d’un titre et le début du suivant, quand ils s’enchaînent seuls (jamais quand vous passez un titre). 0 s : désactivé. Consomme un peu plus de batterie.',
    },
    playback: {
      autoplayLabel: 'Lecture automatique',
      autoplayDesc: 'Continue avec des titres similaires quand votre file d’attente est terminée.',
      magicShuffleLabel: 'Aléatoire magique',
      magicShuffleDesc: 'Ajoute une troisième position au bouton aléatoire : vos titres mélangés avec des titres proches des mêmes artistes. Désactivé, le bouton n’a que deux positions.',
      alwaysPreviousLabel: 'Toujours revenir au titre précédent',
      alwaysPreviousDesc: 'Sinon, après 3 secondes de lecture, Précédent redémarre le titre.',
      nativePlayerLabel: 'Lecteur audio Android',
      nativePlayerDesc: 'Utilise le moteur de lecture d’Android, plus économe, surtout écran éteint. À désactiver seulement en cas de souci de lecture.',
      nativePlayerRestartTitle: 'Relancez Musonic',
      nativePlayerRestartMessage: "Le changement s'applique au prochain lancement : fermez Musonic (glissez-le hors des applis récentes), puis rouvrez-le.",
      autoDownloadLabel: 'Téléchargement automatique',
      autoDownloadDesc: 'Télécharge les titres écoutés pour les retrouver hors ligne.',
      autoDownloadAlertTitle: 'Téléchargement automatique',
      autoDownloadAlertMessage: 'Musonic téléchargera automatiquement les titres que vous écoutez. Cela utilise de l’espace sur votre téléphone et de la bande passante sur votre serveur. L’activer ?',
      autoDownloadAlertConfirm: 'Activer',
      autoDownloadAlertCancel: 'Annuler',
      wifiOnlyLabel: 'Wi-Fi uniquement',
      wifiOnlyDesc: 'En données mobiles, Musonic vous demande votre accord avant de télécharger.',
      qualityWifiLabel: 'Qualité en Wi-Fi',
      qualityMobileLabel: 'Qualité en données mobiles',
      qualityDesc: 'Une qualité plus haute consomme plus de données. Les téléchargements restent toujours en qualité originale.',
      qualityHints: {
        original: 'Originale : le fichier tel quel, sans conversion. Sa taille dépend du format (beaucoup plus en FLAC).',
        high: '320 kbit/s : haute qualité, environ 145 Mo par heure.',
        medium: '192 kbit/s : qualité intermédiaire, environ 85 Mo par heure.',
        low: '128 kbit/s : économie de données, environ 60 Mo par heure.',
      },
      qualityOriginal: 'Originale',
      storageLimitLabel: 'Limite de stockage',
      storageLimitDesc: (used: string) => `Utilisé : ${used}. Au-delà, les nouveaux téléchargements sont refusés.`,
      storageLimitNone: 'Sans limite',
      storageLimitGB: (n: number) => `${n} Go`,
    },
    display: {
      lockRotationLabel: 'Verrouiller l’orientation',
      lockRotationDesc: 'Garde Musonic en portrait, même quand vous tournez le téléphone.',
      navBarPositionLabel: 'Position de la navigation (paysage)',
      navBarLeft: 'Gauche',
      navBarRight: 'Droite',
      fullscreenLabel: 'Plein écran',
      fullscreenDesc: 'Masque la barre d’état en haut de l’écran : heure, Wi-Fi, batterie et notifications.',
      fullPlayerLayoutLabel: 'Position de la pochette (paysage)',
      fullPlayerLayoutDesc: "Côté de la pochette quand le lecteur plein écran est en mode paysage.",
      fullPlayerCoverLeft: 'Pochette à gauche',
      fullPlayerCoverRight: 'Pochette à droite',
      homeDateLabel: "Date sur l'Accueil",
      homeDateDesc: "Affiche la date au-dessus du titre de l'Accueil.",
      startTabLabel: 'Onglet au démarrage',
      startTabDesc: 'L’écran affiché à l’ouverture de Musonic, à partir du prochain lancement.',
      hapticsLabel: 'Retours haptiques',
      hapticsDesc: 'Petites vibrations quand vous touchez les boutons.',
    },
    offline: {
      autoOnlineLabel: 'Reconnexion automatique',
      autoOnlineDesc: "Repasse en ligne automatiquement quand le serveur est de nouveau accessible.",
    },
    updates: {
      sectionTitle: 'À propos',
      checkButton: 'Vérifier les mises à jour',
      upToDateTitle: 'Vous êtes à jour',
      upToDateMessage: (local: string, remote: string) =>
        `Vous êtes actuellement sur la dernière version disponible.\nVotre version : v${local}\nDernière version en ligne : v${remote}`,
      newVersionTitle: 'Mise à jour disponible',
      newVersionMessage: (v: string) => `La version ${v} est disponible sur GitHub.`,
      viewRelease: 'Voir la release',
      error: 'Vérification impossible. Vérifiez votre connexion.',
    },
  },

  // ─── Downloads ────────────────────────────────────────────────────────────────
  downloads: {
    deleteSongTitle: 'Supprimer ce téléchargement',
    deleteSongMessage: (title: string) => `Supprimer « ${title} » de vos téléchargements ?`,
    deletePlaylistTitle: 'Supprimer les téléchargements',
    deletePlaylistMessage: (name: string, n: number) =>
      `Supprimer la playlist « ${name} » (${n} titre${n !== 1 ? 's' : ''}) de vos téléchargements ?`,
    deleteConfirm: 'Supprimer',
    cancelButton: 'Annuler',
    mobileDataTitle: 'Vous êtes en données mobiles',
    mobileDataMessage: (n: number) =>
      `Les téléchargements se font en Wi-Fi uniquement. Télécharger ${n > 1 ? `ces ${n} titres` : 'ce titre'} quand même avec vos données mobiles ?`,
    mobileDataConfirm: 'Télécharger',
    storageFull: 'Limite de stockage atteinte : téléchargement refusé.',
  },

  // ─── Full Screen Player ────────────────────────────────────────────────────
  fullScreenPlayer: {
    lyricsTitle: 'Paroles',
    close: 'Réduire le lecteur',
    options: 'Options du titre',
    addToPlaylist: 'Ajouter à une playlist',
    like: 'Ajouter aux titres likés',
    unlike: 'Retirer des titres likés',
    downloaded: 'Téléchargé',
    position: 'Position de lecture',
    quality: (q: string) => `Qualité : ${q}`,
    play: 'Lecture',
    pause: 'Pause',
    previous: 'Titre précédent',
    next: 'Titre suivant',
    queue: "File d'attente",
    shuffleOff: 'Lecture aléatoire désactivée',
    shuffleOn: 'Lecture aléatoire activée',
    shuffleMagic: 'Lecture aléatoire magique',
    repeatOff: 'Répétition désactivée',
    repeatAll: 'Répéter la file',
    repeatOne: 'Répéter le titre',
  },

  // ─── Lyrics Screen ─────────────────────────────────────────────────────────
  lyricsScreen: {
    noLyrics: 'Paroles non disponibles',
  },

  // ─── Artist Detail ─────────────────────────────────────────────────────────
  artistDetail: {
    unknownArtist: 'Artiste inconnu',
    loading: 'Chargement…',
    popularSongs: 'Populaires',
    popularReleases: 'Sorties populaires',
    similarRecommendations: 'Dans le même style',
    albums: 'Albums',
    similarArtists: 'Artistes similaires',
    inLibrary: (albums: number, songs: number) =>
      `${albums} album${albums !== 1 ? 's' : ''} · ${songs} titre${songs !== 1 ? 's' : ''} dans votre bibliothèque`,
    onlineArtist: 'Artiste · En ligne',
    empty: 'Rien à écouter pour cet artiste pour le moment.',
  },

  // ─── Album Detail ──────────────────────────────────────────────────────────
  mixDetail: {
    loadError: 'Impossible de charger ces titres',
    empty: 'Aucun titre ici pour le moment',
  },

  albumDetail: {
    unknownYear: 'Année inconnue',
    unknownAlbum: 'Album inconnu',
    addedToLibrary: 'Album ajouté à la bibliothèque',
    removedFromLibrary: 'Album retiré de la bibliothèque',
    addToLibrary: 'Ajouter à la bibliothèque',
    removeFromLibraryAction: 'Retirer de la bibliothèque',
    importingAlbum: 'Import de l’album vers votre serveur…',
    stillImportingAlbum: 'Import toujours en cours, veuillez patienter…',
    importError: 'Échec de l’import de l’album',
    add: 'Ajouter',
    added: 'Ajouté',
    download: 'Télécharger',
    downloaded: 'Téléchargé',
    more: 'Plus',
    options: 'Options de l’album',
    loadError: 'Impossible de charger l’album',
    released: (year: number | string) => `Sortie en ${year}`,
  },

  // ─── Pages de détail (album, playlist, artiste, mix) ───────────────────────
  detail: {
    summary: (n: number, seconds: number) => {
      const min = Math.round(seconds / 60);
      const h = Math.floor(min / 60);
      const length = h > 0 ? `${h} h ${String(min % 60).padStart(2, '0')}` : `${min} minute${min !== 1 ? 's' : ''}`;
      return `${n} titre${n !== 1 ? 's' : ''}, ${length}`;
    },
  },

} as const;

export type Translations = typeof t;
