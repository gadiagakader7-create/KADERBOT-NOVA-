# Cadrage des ressources locales XHYBRIS Nova

## Sources consultées

- Transformers.js : https://huggingface.co/docs/transformers.js/index
  - Exécute des modèles ONNX dans le navigateur via ONNX Runtime.
  - Les tâches text-to-text, résumé et question-réponse sont prises en charge.
  - Le mode WASM CPU est le défaut ; WebGPU reste expérimental.
  - La documentation recommande les modèles quantifiés dans les environnements contraints.

- Google FLAN-T5-small : https://huggingface.co/google/flan-t5-small
  - Modèle text-to-text de 77M paramètres.
  - Licence Apache 2.0.
  - La fiche indique la prise en charge du français parmi de nombreuses langues.

- Version ONNX web-ready : https://huggingface.co/Xenova/flan-t5-small
  - Poids ONNX destinés à Transformers.js.
  - Exemple d’utilisation avec la pipeline `text2text-generation`.

- Wikimedia Data Dumps : https://meta.wikimedia.org/wiki/Data_dumps
  - Les dumps Wikimedia sont téléchargeables et réutilisables.
  - Ils sont conçus comme des données brutes et nécessitent une préparation avant un usage mobile.

## Décision de conception

L’application reste légère. Les ressources lourdes sont optionnelles et gérées par un registre local : Synthétiseur, Librairie et données utilisateur. Le plafond logique est de 500 MiB pour le Synthétiseur, 300 MiB pour la Librairie et 200 MiB pour les données utilisateur, avec un plafond total de 1 GiB. Le gestionnaire doit vérifier l’espace temporaire nécessaire avant tout téléchargement et ne doit pas stocker les gros contenus dans `localStorage`.
