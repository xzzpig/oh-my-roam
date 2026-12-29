{
  description = "Development shell for oh-my-roam";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "aarch64-darwin" "aarch64-linux" "x86_64-darwin" "x86_64-linux" ];
    in {
      devShells = nixpkgs.lib.genAttrs systems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          node = pkgs.nodejs_26;
          # Roam looks for npm relative to process.execPath. A symlink resolves
          # to nodejs-slim, outside the prefix containing npm.
          roamNode = pkgs.symlinkJoin {
            name = "roam-nodejs-${node.version}";
            paths = [ node ];
            postBuild = ''
              rm "$out/bin/node"
              cp -L ${node}/bin/node "$out/bin/node"
              "$out/bin/node" "$out/lib/node_modules/npm/bin/npm-cli.js" --version
            '';
          };
        in {
          default = pkgs.mkShell {
            packages = with pkgs; [ roamNode pnpm_11 git jq jsonschema-cli ];
            shellHook = ''
              export OH_MY_ROAM_ROOT="$PWD"
            '';
          };
        });
    };
}
