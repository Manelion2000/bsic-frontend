# Circuits de validation des habilitations

La page **Circuits de validation** (`/bacircuit`) affiche les étapes et toutes les plateformes non archivées rattachées à chaque circuit. La recherche porte sur les noms et les codes. Les filtres de statut et de plateforme se combinent.

## Configurer un circuit

1. Avec le rôle `BA_ADMIN`, ouvrez **Nouveau circuit** ou **Création guidée**. Le modèle simple prépare une étape, le modèle standard en prépare quatre. Le choix d’un modèle ne crée rien en base.
2. Renseignez le nom du circuit. Pour chaque étape, choisissez un département ou un service, puis une fonction ou un rôle. Une même structure ne peut apparaître deux fois dans le circuit.
3. Réordonnez les étapes et sauvegardez. **Tester la version enregistrée** vérifie la structure enregistrée. La disponibilité des signataires dépend aussi du demandeur et des rôles effectifs.
4. Activez le circuit pour le rendre disponible à l’affectation. Les modèles autonomes du Studio des circuits restent réservés aux démarches.

## Composer le parcours par glisser-déposer

- Dans **Structures**, cherchez une direction ou un service par nom ou par code. Déposez la structure sur une étape vide ou sur le trait vert qui indique la position d’insertion.
- Dans **Validateurs**, déposez une fonction ou un rôle sur la carte concernée. Vérifiez ensuite les paramètres, le délai et les conditions dans le panneau de l’étape.
- Faites glisser une poignée pour déplacer la carte avec ses réglages. Sur un écran tactile, utilisez la poignée pour déplacer et le texte pour faire défiler la liste. Au clavier, utilisez les flèches haut et bas sur la poignée.
- **Annuler** rétablit la modification précédente des étapes. Seul **Enregistrer** transmet le circuit au service.
- Dans la vue visuelle du Studio des circuits libres, déposez une fonction ou un agent sur la moitié supérieure ou inférieure d’une carte pour insérer une étape avant ou après elle. L’ordre des circuits hiérarchiques reste calculé par le service.

## Affecter les plateformes

Avec les habilitations activées et le droit `PLATEFORMES_GERER` ou `BA_ADMIN`, utilisez **Affecter par glisser-déposer**. Déposez une plateforme sur un circuit actif ou déplacez son étiquette entre deux cartes actives. Pour retirer une affectation, utilisez la cible **Détacher du circuit actuel**. Vérifiez la destination et renseignez un motif avant de confirmer. Les listes de sélection offrent les mêmes actions au clavier. Répétez cette opération pour chaque plateforme qui partage le circuit.

Le catalogue (`/informatique/plateformes`) propose les filtres **Actif**, **Non affecté** et **Indisponible**. Une plateforme sans circuit disponible ne peut pas recevoir de nouvelle demande d’habilitation ou de réinitialisation. Une fiche multiplateforme exige un circuit commun.

## Modifier un circuit utilisé

Dupliquez le circuit depuis sa configuration ou la création guidée. La copie reprend les étapes sans les affectations. Activez-la, réaffectez les plateformes, puis désactivez l’ancien circuit. Les demandes en cours gardent leur circuit initial.

Le service refuse une désactivation ou une suppression tant que des plateformes actives sont liées. Le retrait explicite d’une affectation suspend les nouvelles demandes pour la plateforme concernée. Le motif figure dans l’historique de la plateforme.

## API

- `GET /api/circuits/actifs` liste les circuits d’habilitation actifs.
- `GET /api/plateformes?etatCircuit=INDISPONIBLE` applique le filtre avant la pagination. Les autres valeurs sont `ACTIF` et `NON_AFFECTE`.
- `PUT /api/plateformes/{id}/circuit` attend `version`, `idCircuit` et `motif`. Une chaîne vide pour `idCircuit` retire le lien. Si la version a changé, rechargez la fiche et vérifiez à nouveau l’affectation.
