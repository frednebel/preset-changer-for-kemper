# Preset Changer for KEMPER pour LUNA

Add On indépendant pour les KEMPER PROFILER. Nécessite LUNA 3.1.2 ou ultérieur.

**Garde le même mode Browser ou Performance pour la capture et le rappel.** Si tu changes de mode, reviens au mode de l’association avant de rappeler le Rig. Après le changement, clique sur **Actualiser**.

| Appareil | Mode dans l’Add On | Adresse à associer |
| --- | --- | --- |
| Stage, Head, Rack, PowerHead, PowerRack (MK 1 et MK 2 selon le modèle) | Performance | Performance 1–125, Slot 1–5 |
| Même gamme avec un Rig assigné en mode Browser | Browser | Program Change 1–128 défini sur le PROFILER |
| Player niveau I ou II | Player · Niveau I ou II | Banque 1–10, Slot 1–5 |
| Player niveau III | Player · Niveau III | Banque 1–125, Slot 1–5 |

1. Ouvre le fichier `.lunaaddon` avec LUNA. Dans **Add Ons → Windows**, ouvre **Preset Changer for KEMPER**.
2. Relie le PROFILER en **USB-B** quand son système expose le port USB MIDI. Pour les modèles équipés d’une entrée MIDI DIN, relie le **MIDI OUT** de ton interface au **MIDI IN** de l’appareil. Sur le Player, utilise de préférence l’USB-B vers l’ordinateur. Son port USB-A peut aussi recevoir les commandes d’une interface USB MIDI compatible branchée côté pédalier.
3. Choisis la sortie MIDI, le canal de réception configuré sur le PROFILER et le mode correspondant. Enregistre ces réglages.
4. Sélectionne une piste LUNA, entre l’adresse et clique sur **Associer à la piste**. **Rappeler maintenant** envoie le message MIDI immédiatement. **Rappel automatique** suit les changements de piste. Le verrouillage pendant l’enregistrement est activé par défaut.

Le mode Performance et le Player niveau III utilisent Bank Select LSB (CC32) puis Program Change. Les modes Browser et Player niveaux I/II envoient le Program Change seul. Les anciennes associations sont lues en mode Performance. L’Add On bloque le rappel d’une association quand son mode diffère du mode configuré, afin d’éviter de charger un autre Rig par erreur.

## Interface et diagnostic

Le sélecteur **Language** offre English et Français. L’anglais est la langue initiale et ton choix est mémorisé par LUNA sur cet ordinateur. Le filtre de pistes, le dernier envoi, la dernière capture et la fenêtre de diagnostic sont disponibles dans les deux langues.

## Détecter le mode du PROFILER

Pour les Stage, Head et Rack, l’Add On interroge le PROFILER via les ports MIDI sélectionnés à l’ouverture, après enregistrement des réglages, lors d’une actualisation et au début de la capture. Un retour SysEx valide met à jour le mode actif. Sans réponse, le mode configuré sert de secours. Les modes Player sont sélectionnés manuellement.

Le **Diagnostic** affiche le mode actif, le mode confirmé et le résultat de la requête. La capture attend ensuite séparément le changement de Rig. Le paramètre de mode est décrit dans le projet [FBV2MIDI](https://github.com/wrbi/FBV2MIDI/blob/b111912/Kemper/KPA_defines.h).

## Capturer le Rig sur une piste

Si le Kemper ne transmet pas son adresse MIDI, charge le Rig sur l’appareil, saisis son adresse dans l’Add On et clique sur **Capturer le preset**. Le nom du Rig actif est lu et enregistré avec l’adresse saisie. Pour laisser le Kemper transmettre l’adresse, laisse le champ d’adresse vide avant de lancer la capture.

1. Dans **Connexion MIDI**, ajoute une entrée de retour du Kemper. En USB-B, choisis le PROFILER en entrée et en sortie. En DIN, ajoute un câble du **MIDI OUT** du PROFILER au **MIDI IN** de l’interface.
2. Sur les modèles qui le proposent, active **UI to MIDI** dans les réglages système du Kemper. Sélectionne une piste LUNA, clique sur **Capturer le preset**, puis recharge ou sélectionne le Rig sur l’appareil. Le canal MIDI du message doit correspondre au canal configuré dans l’Add On. En mode Performance et Player III, la capture attend aussi le CC32 pour connaître la banque. Si ton appareil transmet les banques MIDI sur 0–4 plutôt que 1–5, règle **Première valeur CC32** sur 0. Le réglage vaut pour le rappel et la capture.
3. L’Add On associe l’adresse entendue à la piste et demande automatiquement le nom du Rig actif par SysEx. Si la première demande reste sans réponse, une seconde part automatiquement. Si le Kemper ne renvoie pas le nom, l’adresse est conservée et l’Add On le signale.

Le **PROFILER Remote** est un contrôleur pour un Head ou un Rack. Connecte LUNA au PROFILER qu’il pilote. La capture associe une adresse MIDI et, si disponible, le nom du Rig. Le contenu sonore complet reste stocké sur le Kemper. Le rappel et la capture ont été testés avec le moteur LUNA simulé. La capture dépend des messages émis par le modèle et le firmware connectés.

- [Manuel officiel KEMPER PROFILER, modes Performance et Browser, pages 405–410](https://www.kemper-amps.com/download/692/Main-Manual-14.2)
- [Manuel officiel PROFILER Player, chapitre MIDI, pages 195–196](https://www.kemper-amps.com/download/693/Main-Manual-for-PROFILER-Player-14.2)
- [MidiCaptain4Kemper, référence communautaire pour la lecture du nom du Rig](https://github.com/gstrotmann/MidiCaptain4Kemper)
