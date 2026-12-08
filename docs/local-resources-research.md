
## Proposition de packs encyclopédiques

Pour XHYBRIS Nova, les fichiers ZIM ne doivent pas être intégrés directement dans MiniSearch. Ils sont adaptés à la lecture hors ligne avec Kiwix, tandis que le CognitiveEngine a besoin d’enregistrements textuels indexables. La chaîne recommandée est donc : source libre, préparation hors ligne, découpage en fiches courtes, index MiniSearch, puis pack téléchargé par XHYBRIS.

Le premier pack candidat est une encyclopédie générale francophone dérivée de Wikipédia en variante `mini`, qui ne conserve que l’introduction et l’infobox. Kiwix indique que cette variante économise environ 95 % d’espace par rapport à la version complète ; sa taille réelle doit toutefois être mesurée dans le catalogue au moment de figer la version. Les textes Wikimedia sont principalement réutilisables sous CC BY-SA 4.0 et GFDL, avec attribution et partage à l’identique à respecter : https://get.kiwix.org/en/faq-items/what-do-mini-nopic-and-maxi-mean-in-the-wikipedia-zim-files/ et https://dumps.wikimedia.org/legal.html.

Le deuxième pack candidat est Vikidia français. Il complète Wikipédia par des explications plus simples, adaptées à une lecture rapide et pédagogique. Le contenu de Vikidia est annoncé sous CC BY-SA 3.0 sauf mention contraire : https://fr.vikidia.org/wiki/Vikidia:Accueil. Une version sans images ou un export textuel préparé serait préférable pour rester dans le plafond mobile.

Le troisième pack recommandé n’est pas une autre copie généraliste, mais un pack spécialisé. Le choix prioritaire est un pack sciences, technologie et vie pratique préparé à partir de sources libres et attribuées. Cette séparation améliore la pertinence de MiniSearch et évite de charger trois corpus redondants. Un pack Wikivoyage ou médical pourrait être ajouté plus tard, après vérification séparée des licences et de la sécurité éditoriale.

La cible de 300 Mo doit être appliquée au contenu préparé et à son index, pas seulement au fichier téléchargé. Une marge doit rester disponible pour les fichiers temporaires, l’index MiniSearch et les mises à jour. Aucun pack définitif ne doit être choisi sans mesurer : taille compressée, taille décompressée, taille de l’index, nombre de fiches et temps d’indexation sur Android.
