#!/usr/bin/env bash
# Clone or update every documentation repository the indexer reads in full.
# Sparse where a repository is mostly media or code that is not indexed.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p vendor

repo() { # folder, owner/name, then the folders to check out (none = everything)
  local dir="vendor/$1" name="$2"
  shift 2
  if [ -d "$dir/.git" ]; then
    # A repository that moved can be replaced by someone else's under the old
    # name, so never follow one to a new owner without a person looking.
    local origin
    origin=$(git -C "$dir" remote get-url origin)
    case "$origin" in *"$name"*) ;; *) echo "$dir points at $origin, expected $name" >&2; exit 1 ;; esac
    git -C "$dir" pull --ff-only -q
    return
  fi
  if [ $# -eq 0 ]; then
    git clone -q --depth 1 "https://github.com/$name" "$dir"
  else
    git clone -q --depth 1 --filter=blob:none --sparse "https://github.com/$name" "$dir"
    git -C "$dir" sparse-checkout set "$@"
  fi
}

repo gm0 gamemanual0/gm0
repo ftcdocs FIRST-Tech-Challenge/ftcdocs
repo ftc-sdk FIRST-Tech-Challenge/FtcRobotController
repo rr-quickstart acmerobotics/road-runner-quickstart
repo road-runner acmerobotics/road-runner road-runner-docs
repo pedro-lib Pedro-Pathing/PedroPathing
repo pedro-quickstart Pedro-Pathing/Quickstart TeamCode
repo solverslib FTC-23511/SolversLib core pedroPathing examples
repo ftc-dashboard acmerobotics/ftc-dashboard docs
repo cookbook dr-hextanium/cookbook src
repo control-lab stoicescueric/control-lab docs
# wpilibsuite/frc-docs now redirects to a personal account. This is the official one.
repo wpilib-docs wpilibsuite/wpilib-docs source
repo advantagescope Mechanical-Advantage/AdvantageScope docs/docs
repo visionbench deltacv/VisionBench documents
