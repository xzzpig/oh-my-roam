{
  description = "Development shell for oh-my-roam";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "aarch64-darwin" "aarch64-linux" "x86_64-darwin" "x86_64-linux" ];
    in {
      devShells = nixpkgs.lib.genAttrs systems (system:
        let pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.mkShell {
            packages = with pkgs; [ nodejs_26 pnpm_11 git jq jsonschema-cli ];
            shellHook = ''
              export OH_MY_ROAM_ROOT="$PWD"
            '';
          };
        });
    };
}
