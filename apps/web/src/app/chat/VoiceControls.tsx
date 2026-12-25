"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack } from "@astryxdesign/core/Layout";
import { VolumeIcon, VolumeOffIcon } from "@/components/icons";
import { VOICE_LANGS, type VoiceLang } from "@/lib/voice";

interface VoiceControlsProps {
  lang: VoiceLang;
  onToggleLang: () => void;
  canListen: boolean;
  isListening: boolean;
  onToggleMic: () => void;
  isMicDisabled: boolean;
  canSpeak: boolean;
  isSpeakerOn: boolean;
  onToggleSpeaker: () => void;
}

/** Next to the send button: the voice language, the "read replies aloud" switch and the push-to-talk mic. */
export function VoiceControls(p: VoiceControlsProps) {
  const other: VoiceLang = p.lang === "en-IN" ? "hi-IN" : "en-IN";
  return (
    <HStack gap={1} vAlign="center">
      {p.canListen && (
        <Button
          label={`Voice language: ${VOICE_LANGS[p.lang].name}`}
          tooltip={`Speaking ${VOICE_LANGS[p.lang].name} (${p.lang}). Tap for ${VOICE_LANGS[other].name}.`}
          variant="ghost"
          size="sm"
          isDisabled={p.isListening}
          onClick={p.onToggleLang}
        >
          {VOICE_LANGS[p.lang].short}
        </Button>
      )}
      {p.canSpeak && (
        <IconButton
          label={p.isSpeakerOn ? "Turn off spoken replies" : "Turn on spoken replies"}
          tooltip={p.isSpeakerOn ? "Genie reads replies aloud (tap to turn off)" : "Have Genie read replies aloud"}
          icon={<Icon icon={p.isSpeakerOn ? VolumeIcon : VolumeOffIcon} size="sm" />}
          variant={p.isSpeakerOn ? "secondary" : "ghost"}
          size="sm"
          onClick={p.onToggleSpeaker}
        />
      )}
      <IconButton
        label={p.isListening ? "Stop listening" : "Voice input"}
        tooltip={
          !p.canListen
            ? "Voice input needs Chrome, Edge or Safari. You can still type."
            : p.isListening
              ? "Tap to stop and send"
              : "Tap to speak"
        }
        icon={<Icon icon="microphone" size="sm" />}
        variant={p.isListening ? "primary" : "ghost"}
        size="sm"
        isDisabled={!p.canListen || p.isMicDisabled}
        onClick={p.onToggleMic}
      />
    </HStack>
  );
}
